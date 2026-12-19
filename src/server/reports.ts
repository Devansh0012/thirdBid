import { z } from "zod";
import type { AuditEntry, DashboardResponse, Notification } from "@/lib/contract";
import type { Buyer } from "./buyer";
import { db, money, type Sql } from "./db";
import { fail, validate } from "./http";
import { approvals, orders } from "./orders";
import { listRfqs } from "./rfqs";

export function approvalList(buyer: Buyer, status: string | null) {
  return approvals(buyer.orgId,{status:status === null ? undefined : validate(z.enum(["PENDING","APPROVED","REJECTED"]),status)});
}

async function unreadCount(sql: Sql, buyer: Buyer) {
  const [row] = await sql.query<{n:number}>("SELECT count(*)::int AS n FROM notifications WHERE org_id=$1 AND user_id=$2 AND read_at IS NULL",
    [buyer.orgId,buyer.userId]);
  return row!.n;
}

export async function notifications(buyer: Buyer, unread: boolean) {
  const items = await db().query<Notification>(`SELECT id,kind,title,body,href,created_at AS "createdAt",read_at AS "readAt"
    FROM notifications WHERE org_id=$1 AND user_id=$2 AND (NOT $3::boolean OR read_at IS NULL)
    ORDER BY created_at DESC LIMIT 100`,[buyer.orgId,buyer.userId,unread]);
  return {items,unreadCount:await unreadCount(db(),buyer)};
}

export function markRead(buyer: Buyer, input: unknown) {
  const {ids} = validate(z.strictObject({ids:z.array(z.uuid()).optional()}),input);
  return db().tx(async sql => {
    await sql.query(`UPDATE notifications SET read_at=now() WHERE org_id=$1 AND user_id=$2 AND read_at IS NULL
      AND ($3::text[] IS NULL OR id::text=ANY($3))`,[buyer.orgId,buyer.userId,ids ?? null]);
    return {unreadCount:await unreadCount(sql,buyer)};
  });
}

export function auditLog(buyer: Buyer, id: string | null) {
  if (buyer.role === "PROCUREMENT_MANAGER") fail("FORBIDDEN","An administrator or finance approver is required.");
  return db().query<AuditEntry>(`SELECT a.id,COALESCE(p.email,'Supplier') AS actor,a.action,a.entity,
    a.entity_id AS "entityId",a.created_at AS "createdAt" FROM audit_logs a
    LEFT JOIN profiles p ON a.actor_type='MEMBER' AND p.id=a.actor_id
    LEFT JOIN procurement_requests r ON r.id=a.entity_id AND r.org_id=a.org_id
    WHERE a.org_id=$1 AND ($2::text IS NULL OR a.entity_id::text=$2)
    AND (a.actor_type<>'SUPPLIER' OR r.closes_at <= $3)
    ORDER BY a.created_at DESC LIMIT 200`,[buyer.orgId,id,new Date()]);
}

export function dashboard(buyer: Buyer): Promise<DashboardResponse> {
  return db().tx(async sql => {
    const now = new Date();
    const rfqs = await listRfqs(buyer,sql,now);
    const pending = await approvals(buyer.orgId,{status:"PENDING"},sql);
    const issued = await orders(buyer.orgId,undefined,undefined,sql);
    const [policy] = await sql.query<DashboardResponse["policy"]>(`
      SELECT count(*) FILTER (WHERE prev.eligibility <> 'ELIGIBLE')::int AS "revisionsAfterFinding",
        count(*) FILTER (WHERE v.revision=q.latest_revision AND v.eligibility='INELIGIBLE')::int AS "ineligibleQuotes",
        count(*) FILTER (WHERE v.revision=q.latest_revision)::int AS "quotesTotal"
      FROM procurement_requests r JOIN quotations q ON q.request_id=r.id
      JOIN quotation_revisions v ON v.quotation_id=q.id
      LEFT JOIN quotation_revisions prev ON prev.quotation_id=q.id AND prev.revision=v.revision-1
      WHERE r.org_id=$1 AND r.closes_at <= $2`,[buyer.orgId,now]);
    const count = (state:string) => rfqs.filter(r => r.state===state).length;
    const recent = issued.filter(o => +new Date(o.approvedAt) >= +now-30*86400000);
    return {
      role:buyer.role,
      counts:{draft:count("DRAFT"),open:count("OPEN"),closed:count("CLOSED"),ordered:count("ORDERED"),
        pendingApprovals:pending.length,unacknowledgedOrders:issued.filter(o => o.status==="ISSUED").length},
      spend:{orderedTotalPaise:money(issued.reduce((sum,o)=>sum+o.totalPaise,0)),orderedCount:issued.length,
        last30DaysPaise:money(recent.reduce((sum,o)=>sum+o.totalPaise,0))},
      policy:policy!,recentRfqs:rfqs.slice(0,5),pendingApprovals:pending,recentOrders:issued.slice(0,5),
    };
  });
}
