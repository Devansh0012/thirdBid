import type { NextRequest } from "next/server";
import { randomUUID } from "node:crypto";
import { BUYER_COOKIE, type Policy } from "@/lib/contract";
import { db, digest, token } from "./db";
import { fail, sessionResponse } from "./http";

function buyerId(request: NextRequest) {
  const value = request.cookies.get(BUYER_COOKIE)?.value;
  if (!value) return;
  return db().prepare<[string], { id: string }>("SELECT id FROM buyers WHERE token_digest = ?").get(digest(value))?.id;
}

export function buyerSession(request: NextRequest) {
  const existing = buyerId(request);
  if (existing) return Response.json({ ok: true });
  const id = randomUUID();
  const value = token();
  db().prepare("INSERT INTO buyers(id, token_digest) VALUES (?, ?)").run(id, digest(value));
  return sessionResponse(request, BUYER_COOKIE, value, { ok: true });
}

export function requireBuyer(request: NextRequest): string {
  return buyerId(request) ?? fail("UNAUTHENTICATED", "Start a buyer session.");
}

export function getBuyerRfqPolicy(rfqId: string, buyerId: string): Policy {
  const row = db().prepare<[string, string], { policy_json: string }>(
    "SELECT policy_json FROM rfqs WHERE id = ? AND buyer_id = ?"
  ).get(rfqId, buyerId);
  if (!row) fail("FORBIDDEN", "This RFQ is unavailable to this buyer.");
  return JSON.parse(row.policy_json);
}
