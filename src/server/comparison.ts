import { randomBytes } from "node:crypto";
import type { z } from "zod";
import type { DecisionSchemaV4, BuyerRfqViewV2, SupplierResult, SupplierSource } from "@/lib/contract";
import type { NextRequest } from "next/server";
import { buyerRead, type Buyer } from "./buyer";
import { db, type Sql } from "./db";
import { decide } from "./evaluator";
import { audit, notify, rfqLink } from "./events";
import { fail } from "./http";
import { approvals, orders, approvalSelect, orderSelect, approvalFromJson, orderFromJson } from "./orders";
import { lockRound, roundColumns, type Round } from "./rfqs";
import { versions, historySql, type StoredVersion } from "./supplier";

type Participant = {
  supplierId:string; name:string; domain:string|null; source:SupplierSource; history:StoredVersion[]|null; submitted:boolean; linkOpened:boolean;
};
type Snapshot = Pick<Round,"id"|"title"|"state"|"policy"|"opensAt"|"closesAt"|"createdBy"> &
  Pick<BuyerRfqViewV2,"approval"|"order"> & {participants:Participant[]; closed:boolean};

// Locked writes already have an authorized buyer. Polling reads resolve membership in this same statement.
function snapshotSql(locked: boolean) {
  const now = locked ? "$2" : "$4";
  return `WITH target AS (
    SELECT ${roundColumns(now)},r.org_id,r.policy_snapshot AS policy,
      json_build_object('userId',p.id,'email',p.email) AS "createdBy",
      r.state <> 'DRAFT' AND r.closes_at <= ${now} AS closed
    FROM procurement_requests r JOIN profiles p ON p.id=r.created_by
    WHERE r.org_id=${locked ? "$1" : 'm."orgId"'} AND r.id::text=${locked ? "$3" : "$5"}
  )
  SELECT t.*,
    (SELECT COALESCE(json_agg(json_build_object(
        'supplierId',s.id,'name',s.name,'domain',s.domain,'source',s.source,'submitted',q.id IS NOT NULL,
        'linkOpened',i.redeemed_at IS NOT NULL,'history',CASE WHEN t.closed THEN (${historySql}) END
      ) ORDER BY s.name,s.id),'[]')
      FROM supplier_invitations i JOIN suppliers s ON s.id=i.supplier_id
      LEFT JOIN quotations q ON q.invitation_id=i.id WHERE i.request_id=t.id AND i.org_id=t.org_id) AS participants,
    CASE WHEN t.closed THEN (SELECT row_to_json(a) FROM (${approvalSelect}
      WHERE r.org_id=t.org_id AND r.id=t.id ORDER BY a.requested_at DESC LIMIT 1) a) END AS approval,
    CASE WHEN t.closed THEN (SELECT row_to_json(po) FROM (${orderSelect}
      WHERE r.org_id=t.org_id AND r.id=t.id) po) END AS "order"
  FROM target t`;
}

function buildView(row: Snapshot | null | undefined, now: Date): BuyerRfqViewV2 {
  if (!row) fail("NOT_FOUND","Request not found.");
  const {id,title,state,policy,opensAt,closesAt,createdBy,participants,closed} = row;
  const view: BuyerRfqViewV2 = {
    id,title,state,policy,createdBy,serverNow:now.toISOString(),approval:null,order:null,
    opensAt:opensAt && new Date(opensAt).toISOString(),closesAt:closesAt && new Date(closesAt).toISOString(),
    invitedCount:participants.length,respondedCount:participants.filter(p => p.submitted).length,
    suppliers:participants.map(({supplierId,name,domain,source,submitted,linkOpened}) =>
      ({supplierId,name,domain,source,linkOpened,responded:closed ? submitted : null})),
  };
  if (!closed) return view;
  const results: SupplierResult[] = participants.map(({supplierId,name,domain,source,history}) => {
    const bids = versions(history!,policy);
    return {supplierId,name,domain,source,versions:bids,latest:bids.at(-1) ?? null};
  });
  const latest = results.flatMap(r => r.latest ? [{ ...r.latest,supplierId:r.supplierId }] : []);
  return { ...view,results,decision:decide(policy,latest),
    approval:row.approval && approvalFromJson(row.approval),order:row.order && orderFromJson(row.order) };
}

async function comparison(sql: Sql, id: string, buyer: Buyer) {
  const now = new Date();
  const [row] = await sql.query<Snapshot>(snapshotSql(true),[buyer.orgId,now,id]);
  return buildView(row,now);
}

export async function buyerView(id: string, request: NextRequest) {
  const now = new Date();
  const {value} = await buyerRead<Snapshot>(request,"rfq.read",snapshotSql(false),[now,id]);
  return buildView(value,now);
}

export function recommend(id: string, buyer: Buyer, input: {bidVersionId:string;note?:string}) {
  return db().tx(async sql => {
    await lockRound(sql,id,buyer.orgId);
    const view = await comparison(sql,id,buyer);
    if (view.state !== "CLOSED") fail("RFQ_NOT_CLOSED","Recommendation requires a closed, unordered RFQ.");
    if (view.decision?.status !== "RECOMMENDED" || view.decision.bidVersionId !== input.bidVersionId) {
      fail("APPROVAL_BLOCKED","Only the latest recommended version can be submitted.");
    }
    if (view.approval?.status === "PENDING") return view.approval;
    await sql.query("UPDATE procurement_requests SET state='CLOSED' WHERE id=$1 AND org_id=$2",[id,buyer.orgId]);
    const [row] = await sql.query<{id:string}>(`INSERT INTO approvals(request_id,revision_id,requested_by,note)
      VALUES ($1,$2,$3,$4) RETURNING id`,[id,input.bidVersionId,buyer.userId,input.note ?? null]);
    await audit(sql,buyer.orgId,buyer.userId,"APPROVAL_REQUESTED",id);
    await notify(sql,buyer.orgId,["FINANCE_APPROVER","ORGANIZATION_ADMIN"],"APPROVAL_REQUESTED","Review recommendation",view.title,"/app/approvals");
    return (await approvals(buyer.orgId,{id:row!.id},sql))[0]!;
  });
}

export function financeDecision(id: string, buyer: Buyer, input: z.infer<typeof DecisionSchemaV4>) {
  return db().tx(async sql => {
    const [locked] = await sql.query<{request_id:string}>(`SELECT a.request_id FROM approvals a
      JOIN procurement_requests r ON r.id=a.request_id WHERE a.id::text=$1 AND r.org_id=$2 FOR UPDATE OF r,a`,[id,buyer.orgId]);
    if (!locked) fail("NOT_FOUND","Approval not found.");
    const requestId = locked.request_id;
    const view = await comparison(sql,requestId,buyer);
    const approval = view.approval;
    if (!approval || approval.id !== id) fail("APPROVAL_NOT_PENDING","This approval has been superseded.");
    if (approval.requestedBy.userId === buyer.userId) fail("SELF_APPROVAL","Another approver must decide.");
    const approved = input.decision === "APPROVE";
    const status = ({APPROVE:"APPROVED",REJECT:"REJECTED",CLARIFY:"CLARIFICATION_REQUESTED"} as const)[input.decision];
    if (approval.status === status) return { approval,order:view.order };
    if (approval.status !== "PENDING") fail("APPROVAL_NOT_PENDING","This decision is final.");
    if (approved && (view.state !== "CLOSED" || view.decision?.status !== "RECOMMENDED" ||
      view.decision.bidVersionId !== approval.bidVersionId || view.decision.totalPaise !== approval.totalPaise)) {
      fail("APPROVAL_BLOCKED","Recommendation is no longer valid.");
    }
    await sql.query("UPDATE approvals SET status=$1,decided_by=$2,decided_at=now(),comment=$3 WHERE id=$4",
      [status,buyer.userId,input.comment ?? null,id]);
    await audit(sql,buyer.orgId,buyer.userId,status,requestId);
    const title = status === "CLARIFICATION_REQUESTED" ? "Clarification requested" : "Recommendation " + status.toLowerCase();
    await notify(sql,buyer.orgId,approval.requestedBy.userId,"APPROVAL_DECIDED",title,view.title,rfqLink(requestId));
    if (approved) {
      let issued = false;
      while (!issued) {
        const number = "SANDBOX-PO-" + randomBytes(4).toString("hex").toUpperCase();
        const rows = await sql.query(`INSERT INTO purchase_orders(po_number,request_id,approval_id,revision_id,total_paise,advance_paise)
          VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT(po_number) DO NOTHING RETURNING po_number`,
          [number,requestId,id,approval.bidVersionId,approval.totalPaise,approval.advancePaise]);
        issued = rows.length > 0;
      }
      await sql.query("UPDATE procurement_requests SET state='ORDERED' WHERE id=$1 AND org_id=$2",[requestId,buyer.orgId]);
      await audit(sql,buyer.orgId,buyer.userId,"PO_ISSUED",requestId);
      await notify(sql,buyer.orgId,approval.requestedBy.userId,"PO_ISSUED","Purchase order issued",view.title,"/app/orders");
    }
    return { approval:(await approvals(buyer.orgId,{id},sql))[0]!,order:(await orders(buyer.orgId,requestId,undefined,sql))[0] ?? null };
  });
}
