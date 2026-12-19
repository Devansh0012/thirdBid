import type { NextRequest } from "next/server";
import { SUPPLIER_COOKIE, type BidFields, type BidSubmission, type BidVersion, type Policy, type SupplierRfqViewV2 } from "@/lib/contract";
import { db, digest, token, type Sql } from "./db";
import { audit, notify, rfqLink } from "./events";
import { evaluateBid } from "./evaluator";
import { fail, sessionResponse } from "./http";
import { orders } from "./orders";
import { lockRound, round } from "./rfqs";

type Invite = { id:string; request_id:string; expires_at:Date; redeemed_at:Date|null };
type Session = { invitationId:string; orgId:string; rfqId:string; supplierId:string; name:string };

export function redeem(request: NextRequest, value: string) {
  return db().tx(async sql => {
    const [invite] = await sql.query<Invite>(`SELECT id,request_id,expires_at,redeemed_at FROM supplier_invitations
      WHERE token_digest=$1 FOR UPDATE`,[digest(value)]);
    if (!invite) fail("INVITE_INVALID","Use a valid invitation.");
    if (invite.redeemed_at) fail("INVITE_USED","This link was used. Open the original browser session.");
    const now = new Date();
    if (now >= invite.expires_at) fail("INVITE_EXPIRED","This round has closed.");
    const session = token();
    const expires = new Date(invite.expires_at.getTime() + 7 * 86400000);
    await sql.query("UPDATE supplier_invitations SET redeemed_at=$1,session_digest=$2,session_expires_at=$3 WHERE id=$4",
      [now,digest(session),expires,invite.id]);
    return sessionResponse(request,SUPPLIER_COOKIE,session,{ rfqId:invite.request_id },Math.ceil((+expires - +now)/1000));
  });
}

export function checkScope(value: unknown) {
  if (value && typeof value === "object" && ["supplierId","invitationId","rfqId","orgId"].some(k => k in value)) {
    fail("FORBIDDEN","Supplier and RFQ are fixed by the invitation.");
  }
}

async function requireSupplier(sql: Sql, request: NextRequest, lock = false) {
  checkScope(Object.fromEntries(request.nextUrl.searchParams));
  const value = request.cookies.get(SUPPLIER_COOKIE)?.value;
  if (!value) fail("UNAUTHENTICATED","Redeem an invitation first.");
  const [session] = await sql.query<Session & {expires:Date}>(`SELECT i.id AS "invitationId",i.org_id AS "orgId",
    i.request_id AS "rfqId",s.id AS "supplierId",s.name,i.session_expires_at AS expires
    FROM supplier_invitations i JOIN suppliers s ON s.id=i.supplier_id WHERE i.session_digest=$1
    ${lock ? "FOR UPDATE OF i" : ""}`, [digest(value)]);
  if (!session || session.expires <= new Date()) fail("FORBIDDEN","Supplier session is invalid or expired.");
  return session;
}

export async function versions(sql: Sql, invitationId: string, policy: Policy): Promise<BidVersion[]> {
  const rows = await sql.query<{id:string;revision:number;submittedAt:Date;fields:BidFields}>(`
    SELECT v.id,v.revision,v.submitted_at AS "submittedAt",v.fields FROM quotation_revisions v
    JOIN quotations q ON q.id=v.quotation_id WHERE q.invitation_id=$1 ORDER BY v.revision`,[invitationId]);
  return rows.map(row => ({ ...row, submittedAt:row.submittedAt.toISOString(), ...evaluateBid(policy,row.fields) }));
}

export function supplierView(request: NextRequest): Promise<SupplierRfqViewV2> {
  return db().tx(async sql => {
    const s = await requireSupplier(sql,request);
    const now = new Date();
    const { id,title,state,policy,closesAt,orgName } = await round(sql,s.rfqId,s.orgId,now);
    if (!closesAt) fail("BIDDING_NOT_OPEN","This RFQ has not opened.");
    return {
      rfq:{ id,title,state,policy,closesAt,serverNow:now.toISOString(),buyerName:orgName },
      supplier:{ id:s.supplierId,name:s.name },
      versions:await versions(sql,s.invitationId,policy),
      order:(await orders(s.orgId,id,s.supplierId,sql))[0] ?? null,
    };
  });
}

export function submitBid(request: NextRequest, input: BidSubmission): Promise<BidVersion> {
  return db().tx(async sql => {
    const s = await requireSupplier(sql,request,true);
    await lockRound(sql,s.rfqId,s.orgId);
    const now = new Date();
    const rfq = await round(sql,s.rfqId,s.orgId,now);
    if (rfq.state !== "OPEN") fail("BIDDING_CLOSED","The deadline has passed.");
    const { expectedRevision,...fields } = input;
    if (!Number.isSafeInteger(fields.unitPricePaise * rfq.policy.quantity)) fail("VALIDATION_FAILED","Unit price is too large.");
    const evaluation = evaluateBid(rfq.policy,fields);
    const revision = expectedRevision + 1;
    const [quote] = await sql.query<{id:string}>(`INSERT INTO quotations(request_id,invitation_id,latest_revision)
      SELECT $1,$2,1 WHERE $3::integer=0 ON CONFLICT DO NOTHING RETURNING id`,[s.rfqId,s.invitationId,expectedRevision]);
    const current = quote ?? (await sql.query<{id:string}>(`UPDATE quotations SET latest_revision=latest_revision+1
      WHERE invitation_id=$1 AND latest_revision=$2 RETURNING id`,[s.invitationId,expectedRevision]))[0];
    if (!current) fail("STALE_REVISION","Reload the latest offer before revising.");
    const [version] = await sql.query<{id:string}>(`INSERT INTO quotation_revisions(request_id,quotation_id,revision,fields,
      unit_price_paise,total_paise,advance_percent,advance_paise,eligibility,findings,submitted_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,[s.rfqId,current.id,revision,fields,fields.unitPricePaise,
      evaluation.totalPaise,fields.advancePercent,evaluation.advancePaise,evaluation.eligibility,JSON.stringify(evaluation.findings),now]);
    await audit(sql,s.orgId,s.supplierId,"QUOTE_RECEIVED",s.rfqId,"request","SUPPLIER");
    if (revision === 1) await notify(sql,s.orgId,rfq.createdBy.userId,"QUOTE_RECEIVED","Response received",rfq.title,rfqLink(s.rfqId));
    return { id:version!.id,revision,submittedAt:now.toISOString(),fields,...evaluation };
  });
}

export function acknowledge(request: NextRequest) {
  return db().tx(async sql => {
    const s = await requireSupplier(sql,request,true);
    const [order] = await orders(s.orgId,s.rfqId,s.supplierId,sql);
    if (!order) fail("NOT_FOUND","No order for this supplier.");
    if (order.status === "ACKNOWLEDGED") return order;
    await sql.query("UPDATE purchase_orders SET status='ACKNOWLEDGED',acknowledged_at=now() WHERE po_number=$1",[order.poNumber]);
    await audit(sql,s.orgId,s.supplierId,"PO_ACKNOWLEDGED",s.rfqId,"request","SUPPLIER");
    await notify(sql,s.orgId,["ORGANIZATION_ADMIN","PROCUREMENT_MANAGER","FINANCE_APPROVER"],"PO_ACKNOWLEDGED",
      "Supplier acknowledged order",order.poNumber,rfqLink(s.rfqId));
    return (await orders(s.orgId,s.rfqId,s.supplierId,sql))[0]!;
  });
}
