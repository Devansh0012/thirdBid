import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { SUPPLIER_COOKIE, type BidFields, type BidSubmission, type BidVersion, type Policy, type SupplierRfqView } from "@/lib/contract";
import { db, digest, token } from "./db";
import { evaluateBid } from "./evaluator";
import { fail, sessionResponse } from "./http";
import { readOrder, round } from "./rfqs";

type Invite = { id: string; rfqId: string; expiresAt: string; redeemedAt: string | null };
type Session = { invitationId: string; rfqId: string; supplierId: string; name: string };

export function redeem(request: NextRequest, value: string) {
  return db().transaction(() => {
    const now = new Date().toISOString();
    const invite = db().prepare<[string], Invite>(`
      SELECT id, rfq_id AS rfqId, expires_at AS expiresAt, redeemed_at AS redeemedAt
      FROM invitations WHERE token_digest = ?
    `).get(digest(value));
    if (!invite) fail("INVITE_INVALID", "Use a valid invitation.");
    if (invite.redeemedAt) fail("INVITE_USED", "This link was used. Open the original browser session.");
    if (now >= invite.expiresAt) fail("INVITE_EXPIRED", "This round has closed.");
    const session = token();
    // Keep receipts readable for a week after this invitation's bidding window.
    const expires = Date.parse(invite.expiresAt) + 7 * 86400000;
    db().prepare("UPDATE invitations SET redeemed_at = ?, session_digest = ?, session_expires_at = ? WHERE id = ?")
      .run(now, digest(session), new Date(expires).toISOString(), invite.id);
    return sessionResponse(request, SUPPLIER_COOKIE, session, { rfqId: invite.rfqId }, Math.ceil((expires - Date.parse(now)) / 1000));
  }).immediate();
}

export function checkScope(value: unknown) {
  if (value && typeof value === "object" && ["supplierId", "invitationId", "rfqId"].some(key => key in value)) {
    fail("FORBIDDEN", "Supplier and RFQ are fixed by the invitation.");
  }
}

function requireSupplier(request: NextRequest, now: string): Session {
  checkScope(Object.fromEntries(request.nextUrl.searchParams));
  const value = request.cookies.get(SUPPLIER_COOKIE)?.value;
  if (!value) fail("UNAUTHENTICATED", "Redeem an invitation first.");
  const session = db().prepare<[string, string], Session>(`
    SELECT i.id AS invitationId, i.rfq_id AS rfqId, s.id AS supplierId, s.name
    FROM invitations i JOIN suppliers s ON s.id = i.supplier_id
    WHERE i.session_digest = ? AND i.session_expires_at > ?
  `).get(digest(value), now);
  if (!session) fail("FORBIDDEN", "Supplier session is invalid or expired.");
  return session;
}

export function versions(invitationId: string, policy: Policy): BidVersion[] {
  type Stored = { id: string; revision: number; submittedAt: string; fieldsJson: string };
  return db().prepare<[string], Stored>(`
    SELECT id, revision, submitted_at AS submittedAt, fields_json AS fieldsJson
    FROM bid_versions WHERE invitation_id = ? ORDER BY revision
  `).all(invitationId).map(({ fieldsJson, ...version }) => {
    const fields: BidFields = JSON.parse(fieldsJson);
    return { ...version, fields, ...evaluateBid(policy, fields) };
  });
}

export function supplierView(request: NextRequest): SupplierRfqView {
  return db().transaction(() => {
    const now = new Date().toISOString();
    const session = requireSupplier(request, now);
    const { id, title, state, policy, closesAt } = round(session.rfqId, now);
    if (!closesAt) fail("BIDDING_NOT_OPEN", "This RFQ has not opened.");
    return {
      rfq: { id, title, state, policy, closesAt, serverNow: now, buyerName: "ThirdBid demo buyer" },
      supplier: { id: session.supplierId, name: session.name },
      versions: versions(session.invitationId, policy),
      order: readOrder(id, session.supplierId),
    };
  })();
}

export function submitBid(request: NextRequest, input: BidSubmission): BidVersion {
  // Acquire the write lock before reading server time or comparing revisions.
  return db().transaction(() => {
    const submittedAt = new Date().toISOString();
    const session = requireSupplier(request, submittedAt);
    const rfq = round(session.rfqId, submittedAt);
    if (rfq.state !== "OPEN") fail("BIDDING_CLOSED", "The deadline has passed. Your previous receipt remains available.");
    const { expectedRevision, ...fields } = input;
    const latest = db().prepare<[string], { revision: number }>(
      "SELECT revision FROM bid_versions WHERE invitation_id = ? ORDER BY revision DESC LIMIT 1"
    ).get(session.invitationId);
    if ((latest?.revision ?? 0) !== expectedRevision) fail("STALE_REVISION", "Reload the latest offer before revising.");
    if (!Number.isSafeInteger(fields.unitPricePaise * rfq.policy.quantity)) fail("VALIDATION_FAILED", "Unit price is too large.");
    const evaluation = evaluateBid(rfq.policy, fields);
    const id = randomUUID();
    const revision = expectedRevision + 1;
    db().prepare(`INSERT INTO bid_versions(id,invitation_id,revision,fields_json,total_paise,eligibility,findings_json,submitted_at)
      VALUES (?,?,?,?,?,?,?,?)`).run(id, session.invitationId, revision, JSON.stringify(fields), evaluation.totalPaise,
        evaluation.eligibility, JSON.stringify(evaluation.findings), submittedAt);
    return { id, revision, submittedAt, fields, ...evaluation };
  }).immediate();
}
