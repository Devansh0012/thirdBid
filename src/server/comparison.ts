import { randomBytes } from "node:crypto";
import type { BuyerRfqViewV2, SupplierResult, SupplierSource } from "@/lib/contract";
import type { Buyer } from "./buyer";
import { db, type Sql } from "./db";
import { decide } from "./evaluator";
import { audit, notify, rfqLink } from "./events";
import { fail } from "./http";
import { approvals, orders } from "./orders";
import { lockRound, round } from "./rfqs";
import { versions } from "./supplier";

type Participant = {
  supplierId:string; name:string; domain:string|null; source:SupplierSource; invitationId:string; submitted:boolean;
};

async function comparison(sql: Sql, id: string, buyer: Buyer): Promise<BuyerRfqViewV2> {
  const now = new Date();
  const { title,state,policy,opensAt,closesAt,createdBy } = await round(sql,id,buyer.orgId,now);
  const closed = state === "CLOSED" || state === "ORDERED";
  const participants = await sql.query<Participant>(`SELECT s.id AS "supplierId",s.name,s.domain,s.source,i.id AS "invitationId",
    q.id IS NOT NULL AS submitted FROM supplier_invitations i JOIN suppliers s ON s.id=i.supplier_id
    LEFT JOIN quotations q ON q.invitation_id=i.id WHERE i.request_id=$1 AND i.org_id=$2 ORDER BY s.name,s.id`, [id,buyer.orgId]);
  const view: BuyerRfqViewV2 = {
    id,title,state,policy,opensAt,closesAt,createdBy,serverNow:now.toISOString(),approval:null,order:null,
    invitedCount:participants.length,respondedCount:participants.filter(p => p.submitted).length,
    suppliers:participants.map(({supplierId,name,domain,source,submitted}) =>
      ({supplierId,name,domain,source,responded:closed ? submitted : null})),
  };
  if (!closed) return view;
  const results: SupplierResult[] = [];
  for (const {supplierId,name,domain,source,invitationId} of participants) {
    const history = await versions(sql,invitationId,policy);
    results.push({supplierId,name,domain,source,versions:history,latest:history.at(-1) ?? null});
  }
  const latest = results.flatMap(r => r.latest ? [{ ...r.latest,supplierId:r.supplierId }] : []);
  return { ...view,results,decision:decide(policy,latest),
    approval:(await approvals(buyer.orgId,{requestId:id},sql))[0] ?? null,
    order:(await orders(buyer.orgId,id,undefined,sql))[0] ?? null };
}

export function buyerView(id: string, buyer: Buyer) {
  return db().tx(sql => comparison(sql,id,buyer));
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

export function financeDecision(id: string, buyer: Buyer, input: {decision:"APPROVE"|"REJECT";comment?:string}) {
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
    const status = approved ? "APPROVED" : "REJECTED";
    if (approval.status === status) return { approval,order:view.order };
    if (approval.status !== "PENDING") fail("APPROVAL_NOT_PENDING","This decision is final.");
    if (approved && (view.state !== "CLOSED" || view.decision?.status !== "RECOMMENDED" ||
      view.decision.bidVersionId !== approval.bidVersionId || view.decision.totalPaise !== approval.totalPaise)) {
      fail("APPROVAL_BLOCKED","Recommendation is no longer valid.");
    }
    await sql.query("UPDATE approvals SET status=$1,decided_by=$2,decided_at=now(),comment=$3 WHERE id=$4",
      [status,buyer.userId,input.comment ?? null,id]);
    await audit(sql,buyer.orgId,buyer.userId,status,requestId);
    await notify(sql,buyer.orgId,approval.requestedBy.userId,"APPROVAL_DECIDED","Recommendation " + status.toLowerCase(),view.title,rfqLink(requestId));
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
