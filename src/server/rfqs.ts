import { randomUUID } from "node:crypto";
import type { CreateRfqInput, Invitation, OpenRfqInput, Policy, PurchaseOrder, RfqState, RfqSummary } from "@/lib/contract";
import { db, digest, token } from "./db";
import { fail } from "./http";

type Round = Omit<RfqSummary, "state"> & { buyerId: string; policyJson: string; ordered: number };
const roundQuery = `
  SELECT id, title, buyer_id AS buyerId, policy_json AS policyJson, created_at AS createdAt,
    opens_at AS opensAt, closes_at AS closesAt,
    EXISTS(SELECT 1 FROM orders WHERE rfq_id = rfqs.id) AS ordered
  FROM rfqs`;

function state(row: Round, now: string): RfqState {
  if (row.ordered) return "ORDERED";
  if (!row.closesAt) return "DRAFT";
  return now >= row.closesAt ? "CLOSED" : "OPEN";
}

export function round(id: string, now: string, owner?: string) {
  const row = db().prepare<[string], Round>(roundQuery + " WHERE id = ?").get(id);
  if (!row || (owner !== undefined && owner !== row.buyerId)) fail("FORBIDDEN", "RFQ unavailable to this session.");
  const policy: Policy = JSON.parse(row.policyJson);
  return { id, title: row.title, policy, opensAt: row.opensAt, closesAt: row.closesAt, state: state(row, now), serverNow: now };
}

export function listRfqs(owner: string): RfqSummary[] {
  const now = new Date().toISOString();
  return db().prepare<[string], Round>(roundQuery + " WHERE buyer_id = ? ORDER BY created_at DESC, rowid DESC").all(owner)
    .map(row => ({ id: row.id, title: row.title, createdAt: row.createdAt, opensAt: row.opensAt, closesAt: row.closesAt, state: state(row, now) }));
}

export function createRfq(owner: string, input: CreateRfqInput) {
  const id = randomUUID();
  db().prepare("INSERT INTO rfqs(id,buyer_id,title,policy_json,created_at) VALUES (?,?,?,?,?)")
    .run(id, owner, input.title, JSON.stringify(input.policy), new Date().toISOString());
  return { id };
}

function normalizeDomain(raw?: string) {
  if (!raw?.trim()) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(raw.trim()) ? raw.trim() : "https://" + raw.trim());
    const host = url.hostname.replace(/^www\./, "").replace(/\.+$/, "");
    if (host && !url.username && !url.password) return host;
  } catch { /* Invalid domain, handled below. */ }
  fail("VALIDATION_FAILED", "Check the supplier domain.");
}

export function openRfq(id: string, owner: string, input: OpenRfqInput) {
  return db().transaction(() => {
    const now = new Date();
    const opensAt = now.toISOString();
    if (round(id, opensAt, owner).state !== "DRAFT") fail("RFQ_NOT_DRAFT", "This RFQ has already opened.");
    const closesAt = new Date(now.getTime() + input.durationSeconds * 1000).toISOString();
    const seen = new Set<string>();
    const invitations: Invitation[] = [];
    for (const supplier of input.suppliers) {
      const name = supplier.name.trim().replace(/\s+/g, " ");
      if (name.length < 2) fail("VALIDATION_FAILED", "Enter a supplier name.");
      const domain = normalizeDomain(supplier.domain);
      const companyId = supplier.crustdataId?.trim() || null;
      const key = "name:" + name.normalize("NFKC").toLowerCase();
      for (const identity of [key, domain && "domain:" + domain, companyId && "id:" + companyId]) {
        if (!identity) continue;
        if (seen.has(identity)) fail("DUPLICATE_SUPPLIER", "Resolve duplicate supplier identities before opening.");
        seen.add(identity);
      }
      const supplierId = randomUUID();
      const value = token();
      db().prepare(`INSERT INTO suppliers(id,rfq_id,name,domain,norm_key,crustdata_id,source)
        VALUES (?,?,?,?,?,?,?)`).run(supplierId, id, name, domain, key, companyId, supplier.source);
      db().prepare("INSERT INTO invitations(id,rfq_id,supplier_id,token_digest,expires_at) VALUES (?,?,?,?,?)")
        .run(randomUUID(), id, supplierId, digest(value), closesAt);
      invitations.push({ supplierId, name, token: value, url: "/invite#token=" + value });
    }
    db().prepare("UPDATE rfqs SET opens_at = ?, closes_at = ? WHERE id = ?").run(opensAt, closesAt, id);
    return { closesAt, invitations };
  }).immediate();
}

export function readOrder(id: string, supplierId?: string): PurchaseOrder | null {
  const row = db().prepare<[string, string | null, string | null], { receipt: string }>(`
    SELECT o.receipt_json AS receipt FROM orders o
    JOIN bid_versions v ON v.id = o.bid_version_id JOIN invitations i ON i.id = v.invitation_id
    WHERE o.rfq_id = ? AND (? IS NULL OR i.supplier_id = ?)
  `).get(id, supplierId ?? null, supplierId ?? null);
  return row ? JSON.parse(row.receipt) : null;
}
