import { demoMode } from "./crustdata";
import type { NextRequest } from "next/server";
import { SUPPLIER_COOKIE, type BidFields, type BidSubmission, type BidVersion, type Policy, type PurchaseOrderDocument, type SupplierRfqViewV2 } from "@/lib/contract";
import { db, digest, token, type Sql } from "./db";
import { audit, notify, rfqLink } from "./events";
import { evaluateBid } from "./evaluator";
import { checkOrigin, fail, rateLimit, sessionResponse } from "./http";
import { documentSelect, orderDocument, orders, orderFromJson, orderSelect } from "./orders";
import { lockRound, round, roundColumns, type Round } from "./rfqs";

type Invite = { id:string; request_id:string; expires_at:Date; redeemed_at:Date|null };
type Session = { invitationId:string; orgId:string; rfqId:string; supplierId:string; name:string };

export function redeem(request: NextRequest, value: string) {
  checkOrigin(request);
  rateLimit("allRedemptions", "process");
  rateLimit("redeem", digest(value));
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

function sessionToken(request: NextRequest) {
  checkOrigin(request);
  checkScope(Object.fromEntries(request.nextUrl.searchParams));
  const value = request.cookies.get(SUPPLIER_COOKIE)?.value;
  if (!value) fail("UNAUTHENTICATED","Redeem an invitation first.");
  return value;
}

async function lockSupplier(sql: Sql, request: NextRequest) {
  const value = sessionToken(request);
  const [session] = await sql.query<Session & {expires:Date}>(`SELECT i.id AS "invitationId",i.org_id AS "orgId",
    i.request_id AS "rfqId",s.id AS "supplierId",s.name,i.session_expires_at AS expires
    FROM supplier_invitations i JOIN suppliers s ON s.id=i.supplier_id WHERE i.session_digest=$1
    FOR UPDATE OF i`, [digest(value)]);
  if (!session || session.expires <= new Date()) fail("FORBIDDEN","Supplier session is invalid or expired.");
  return session;
}

export type StoredVersion = {id:string;revision:number;submittedAt:string;fields:BidFields};

// Correlate with exactly one invitation. Never aggregate competitors into a supplier response.
export const historySql = `SELECT COALESCE(json_agg(json_build_object(
  'id',v.id,'revision',v.revision,'submittedAt',v.submitted_at,'fields',v.fields
) ORDER BY v.revision),'[]') FROM quotation_revisions v
JOIN quotations q ON q.id=v.quotation_id WHERE q.invitation_id=i.id`;

export function versions(rows: StoredVersion[], policy: Policy): BidVersion[] {
  return rows.map(row => ({ ...row, submittedAt:new Date(row.submittedAt).toISOString(), ...evaluateBid(policy,row.fields) }));
}

export async function supplierView(request: NextRequest): Promise<SupplierRfqViewV2> {
  const value = sessionToken(request);
  const now = new Date();
  const [row] = await db().query<Omit<Round,"createdBy"> & {expires:Date; supplierId:string; name:string; history:StoredVersion[];
    fictional:boolean; award:SupplierRfqViewV2["order"]}>(`
    SELECT ${roundColumns("$2")},r.policy_snapshot AS policy,o.name AS "orgName",
      NOT EXISTS (SELECT 1 FROM supplier_invitations si JOIN suppliers su ON su.id=si.supplier_id
        WHERE si.request_id=r.id AND si.org_id=r.org_id AND su.source <> 'fictional') AS fictional,
      i.session_expires_at AS expires,s.id AS "supplierId",s.name,(${historySql}) AS history,
      (SELECT row_to_json(po) FROM (${orderSelect}
        WHERE r.org_id=i.org_id AND r.id=i.request_id AND s.id=i.supplier_id) po) AS award
    FROM supplier_invitations i
    JOIN suppliers s ON s.id=i.supplier_id
    JOIN procurement_requests r ON r.id=i.request_id AND r.org_id=i.org_id
    JOIN organizations o ON o.id=i.org_id
    WHERE i.session_digest=$1 AND i.session_expires_at>$2`,[digest(value),now]);
  if (!row || row.expires <= new Date()) fail("FORBIDDEN","Supplier session is invalid or expired.");
  const { id,title,state,policy,closesAt,orgName } = row;
  if (!closesAt) fail("BIDDING_NOT_OPEN","This RFQ has not opened.");
  return {
    demo: demoMode() && row.fictional,
    rfq:{ id,title,state,policy,closesAt,serverNow:now.toISOString(),buyerName:orgName },
    supplier:{ id:row.supplierId,name:row.name },
    versions:versions(row.history,policy),
    order:row.award && orderFromJson(row.award),
  };
}

export async function supplierOrderDocument(request: NextRequest) {
  const value = sessionToken(request);
  const [session] = await db().query<{expires:Date; document:PurchaseOrderDocument|null}>(`
    SELECT i.session_expires_at AS expires,row_to_json(doc) AS document
    FROM supplier_invitations i
    LEFT JOIN LATERAL (
      ${documentSelect}
      AND winner.id=i.id AND r.org_id=i.org_id AND r.id=i.request_id AND r.closes_at <= $2
    ) doc ON true
    WHERE i.session_digest=$1 AND i.session_expires_at > $2`,[digest(value),new Date()]);
  if (!session || session.expires <= new Date()) fail("FORBIDDEN","Supplier session is invalid or expired.");
  return orderDocument(session.document);
}

export function submitBid(request: NextRequest, input: BidSubmission): Promise<BidVersion> {
  return db().tx(async sql => {
    const s = await lockSupplier(sql,request);
    rateLimit("bid", s.invitationId);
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
    const s = await lockSupplier(sql,request);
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
