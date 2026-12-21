import { z } from "zod";
import { decide } from "./evaluator";
import type { DashboardAction, Policy, AuditEntry, DashboardResponse, Notification } from "@/lib/contract";
import type { NextRequest } from "next/server";
import { buyerRead, type Buyer } from "./buyer";
import { db, money, type Sql } from "./db";
import { fail, validate } from "./http";
import { approvals, approvalSelect, orderSelect, approvalFromJson, orderFromJson } from "./orders";
import { rfqLink } from "./events";
import { roundColumns } from "./rfqs";

export function approvalList(buyer: Buyer, status: string | null) {
  return approvals(buyer.orgId,{status:status === null ? undefined : validate(z.enum(["PENDING","APPROVED","REJECTED","CLARIFICATION_REQUESTED"]),status)});
}

async function unreadCount(sql: Sql, buyer: Buyer) {
  const [row] = await sql.query<{n:number}>("SELECT count(*)::int AS n FROM notifications WHERE org_id=$1 AND user_id=$2 AND read_at IS NULL",
    [buyer.orgId,buyer.userId]);
  return row!.n;
}

export async function notifications(request: NextRequest, unread: boolean) {
  const {value} = await buyerRead<{items:Notification[];unreadCount:number}>(request,"rfq.read",`
    SELECT (SELECT count(*)::int FROM notifications
      WHERE org_id=m."orgId" AND user_id=m."userId" AND read_at IS NULL) AS "unreadCount",
      ARRAY(SELECT row_to_json(n) FROM (
        SELECT id,kind,title,body,href,created_at AS "createdAt",read_at AS "readAt"
        FROM notifications WHERE org_id=m."orgId" AND user_id=m."userId" AND (NOT $4::boolean OR read_at IS NULL)
        ORDER BY created_at DESC LIMIT 100
      ) n) AS items`,[unread]);
  return { unreadCount:value!.unreadCount, items:value!.items.map(n => ({ ...n,
    createdAt:new Date(n.createdAt).toISOString(),readAt:n.readAt && new Date(n.readAt).toISOString() })) };
}

export function markRead(buyer: Buyer, input: unknown) {
  const {ids} = validate(z.strictObject({ids:z.array(z.uuid()).optional()}),input);
  return db().tx(async sql => {
    await sql.query(`UPDATE notifications SET read_at=now() WHERE org_id=$1 AND user_id=$2 AND read_at IS NULL
      AND ($3::text[] IS NULL OR id::text=ANY($3))`,[buyer.orgId,buyer.userId,ids ?? null]);
    return {unreadCount:await unreadCount(sql,buyer)};
  });
}

const auditSelect = `SELECT a.id,COALESCE(p.email,'Supplier') AS actor,a.action,a.entity,
    a.entity_id AS "entityId",a.created_at AS "createdAt" FROM audit_logs a
    LEFT JOIN profiles p ON a.actor_type='MEMBER' AND p.id=a.actor_id
    LEFT JOIN procurement_requests r ON r.id=a.entity_id AND r.org_id=a.org_id`;

export function auditLog(buyer: Buyer, id: string | null) {
  if (buyer.role === "PROCUREMENT_MANAGER") fail("FORBIDDEN","An administrator or finance approver is required.");
  return db().query<AuditEntry>(`${auditSelect}
    WHERE a.org_id=$1 AND ($2::text IS NULL OR a.entity_id::text=$2)
    AND (a.actor_type<>'SUPPLIER' OR r.closes_at <= $3)
    ORDER BY a.created_at DESC LIMIT 200`,[buyer.orgId,id,new Date()]);
}

type WorkItem = {
  id: string; title: string; since: string; closesAt: string | null;
  approvalId: string | null; poNumber: string | null; canDecide: boolean;
  policy: Policy | null; offers: Parameters<typeof decide>[1];
};

function action(row: WorkItem): DashboardAction {
  const base = { rfqId: row.id, rfqTitle: row.title, since: new Date(row.since).toISOString(),
    closesAt: row.closesAt && new Date(row.closesAt).toISOString() };
  if (row.poNumber) return { ...base, kind: "AWAIT_ACK", poNumber: row.poNumber };
  if (row.approvalId) return { ...base, kind: row.canDecide ? "DECIDE_APPROVAL" : "AWAITING_APPROVAL", approvalId: row.approvalId };
  if (!row.policy) return { ...base, kind: "OPEN_DRAFT" };
  const decision = decide(row.policy, row.offers);
  return { ...base, eligibleCount: decision.eligibleCount, minEligible: row.policy.minEligibleSuppliers,
    ...(decision.status === "HOLD" ? { kind: "ON_HOLD", holdReasons: decision.reasons } : { kind: "REVIEW_CLOSED" }) };
}

type DashboardRow = Pick<DashboardResponse,"counts"|"spend"|"recentRfqs"|"pendingApprovals"|"recentOrders"> & {
  policy: DashboardResponse["policy"] & { policyViolations: number };
  invited: number;
  activity: AuditEntry[];
  work: WorkItem[];
};

export async function dashboard(request: NextRequest): Promise<DashboardResponse> {
  const now = new Date();
  const {buyer,value} = await buyerRead<DashboardRow>(request,"dashboard.read",`
    WITH rfqs AS (SELECT ${roundColumns("$4")} FROM procurement_requests r WHERE r.org_id=m."orgId"),
    closed AS (SELECT id FROM rfqs WHERE state IN ('CLOSED','ORDERED') AND "closesAt" <= $4),
    pending AS (${approvalSelect} JOIN closed c ON c.id=r.id WHERE r.org_id=m."orgId" AND a.status='PENDING'),
    issued AS (${orderSelect} JOIN closed c ON c.id=r.id WHERE r.org_id=m."orgId"),
    work AS (
      SELECT f.id,f.title,f."closesAt",p.id AS "approvalId",o."poNumber",
        m.role <> 'PROCUREMENT_MANAGER' AND p."requestedBy"->>'userId' <> m."userId"::text AS "canDecide",
        COALESCE(o."approvedAt",p."requestedAt",f."closesAt",f."createdAt") AS since,
        f.state='CLOSED' AND p.id IS NULL AS evaluate
      FROM rfqs f LEFT JOIN pending p ON p."rfqId"=f.id LEFT JOIN issued o ON o."rfqId"=f.id
      WHERE (m.role <> 'FINANCE_APPROVER' AND
        (f.state='DRAFT' OR (f.state='CLOSED' AND f."closesAt" <= $4) OR o.status='ISSUED'))
        OR (p.id IS NOT NULL AND p."requestedBy"->>'userId' <> m."userId"::text)
      ORDER BY since,f.id LIMIT 20
    ),
    policy AS (
      SELECT count(*) FILTER (WHERE prev.eligibility <> 'ELIGIBLE')::int AS "revisionsAfterFinding",
        count(*) FILTER (WHERE v.revision=q.latest_revision AND v.eligibility='INELIGIBLE')::int AS "ineligibleQuotes",
        count(*) FILTER (WHERE v.revision=q.latest_revision AND v.eligibility<>'ELIGIBLE')::int AS "policyViolations",
        count(*) FILTER (WHERE v.revision=q.latest_revision)::int AS "quotesTotal"
      FROM closed r JOIN quotations q ON q.request_id=r.id
      JOIN quotation_revisions v ON v.quotation_id=q.id
      LEFT JOIN quotation_revisions prev ON prev.quotation_id=q.id AND prev.revision=v.revision-1
    )
    SELECT (SELECT json_build_object(
        'draft',count(*) FILTER (WHERE state='DRAFT'),'open',count(*) FILTER (WHERE state='OPEN'),
        'closed',count(*) FILTER (WHERE state='CLOSED'),'ordered',count(*) FILTER (WHERE state='ORDERED'),
        'pendingApprovals',(SELECT count(*) FROM pending),
        'unacknowledgedOrders',(SELECT count(*) FROM issued WHERE status='ISSUED')
      ) FROM rfqs) AS counts,
      (SELECT json_build_object(
        'orderedTotalPaise',COALESCE(sum("totalPaise"),0),'orderedCount',count(*),
        'last30DaysPaise',COALESCE(sum("totalPaise") FILTER (WHERE "approvedAt">=$5),0)
      ) FROM issued) AS spend,
      (SELECT row_to_json(policy) FROM policy) AS policy,
      ARRAY(SELECT row_to_json(item) FROM (
        SELECT w.*,CASE WHEN w.evaluate THEN r.policy_snapshot END AS policy,
          ARRAY(SELECT json_build_object('id',v.id,'revision',v.revision,'fields',v.fields,'supplierId',i.supplier_id)
            FROM supplier_invitations i JOIN quotations q ON q.invitation_id=i.id
            JOIN quotation_revisions v ON v.quotation_id=q.id AND v.revision=q.latest_revision
            WHERE w.evaluate AND i.request_id=w.id AND i.org_id=m."orgId") AS offers
        FROM work w JOIN procurement_requests r ON r.id=w.id AND r.org_id=m."orgId"
        ORDER BY w.since,w.id
      ) item) AS work,
      (SELECT count(*)::int FROM supplier_invitations i JOIN closed c ON c.id=i.request_id
        WHERE i.org_id=m."orgId") AS invited,
      ARRAY(SELECT row_to_json(x) FROM (
        ${auditSelect}
        WHERE a.org_id=m."orgId" AND (a.actor_type<>'SUPPLIER' OR r.closes_at <= $4)
        ORDER BY a.created_at DESC,a.id LIMIT 12
      ) x) AS activity,
      ARRAY(SELECT row_to_json(x) FROM rfqs x ORDER BY "createdAt" DESC,id LIMIT 5) AS "recentRfqs",
      ARRAY(SELECT row_to_json(x) FROM pending x ORDER BY "requestedAt" DESC) AS "pendingApprovals",
      ARRAY(SELECT row_to_json(x) FROM issued x ORDER BY "approvedAt" DESC LIMIT 5) AS "recentOrders"`,
    [now,new Date(+now-30*86400000)]);
  const {counts,spend,recentRfqs,pendingApprovals,recentOrders,activity,invited} = value!;
  const {policyViolations,...policy} = value!.policy;
  const approvedValuePaise = money(spend.orderedTotalPaise);
  return {
    role:buyer.role,counts,policy,approvedValuePaise,policyViolations,actions:value!.work.map(action),
    responseRate:{invited,responded:policy.quotesTotal},
    statusBreakdown:{DRAFT:counts.draft,OPEN:counts.open,CLOSED:counts.closed,ORDERED:counts.ordered},
    recentActivity:activity.map(entry => ({ ...entry,createdAt:new Date(entry.createdAt).toISOString(),
      href:entry.entity==="request" ? rfqLink(entry.entityId) : null })),
    spend:{ ...spend,orderedTotalPaise:approvedValuePaise,last30DaysPaise:money(spend.last30DaysPaise) },
    recentRfqs:recentRfqs.map(r => ({ ...r,createdAt:new Date(r.createdAt).toISOString(),
      opensAt:r.opensAt && new Date(r.opensAt).toISOString(),closesAt:r.closesAt && new Date(r.closesAt).toISOString() })),
    pendingApprovals:pendingApprovals.map(approvalFromJson),recentOrders:recentOrders.map(orderFromJson),
  };
}
