// Buyer and supplier documents are built locally from confirmed policy and evaluated facts.
import { createHash } from "node:crypto";
import type { BidFields, BidVersion, BuyerRfqViewV2, Policy, RfqDocument, RfqInsights, SupplierAssist } from "@/lib/contract";
import { formatDate, formatINR } from "@/lib/format";
import { db } from "@/server/db";

export const hashOf = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex").slice(0, 32);

export async function loadArtifact<T>(requestId: string, kind: string, subject: string, inputHash: string): Promise<T | null> {
  const [row] = await db().query<{ content: T }>("SELECT content FROM ai_artifacts WHERE request_id=$1 AND kind=$2 AND subject=$3 AND input_hash=$4 AND model='deterministic' ORDER BY created_at DESC LIMIT 1", [requestId, kind, subject, inputHash]);
  return row?.content ?? null;
}
export async function saveArtifact(orgId: string, requestId: string, kind: string, subject: string, inputHash: string, model: string, content: unknown) {
  await db().query(`INSERT INTO ai_artifacts(org_id, request_id, kind, subject, input_hash, model, content) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb)
    ON CONFLICT (request_id, kind, subject, input_hash) DO UPDATE SET content=excluded.content, model=excluded.model, created_at=now()`,
    [orgId, requestId, kind, subject, inputHash, model, JSON.stringify(content)]);
}

function commercialRows(p: Policy): { name: string; value: string }[] {
  return [
    { name: "Quantity", value: String(p.quantity) },
    { name: "Delivery", value: `${p.deliveryCity}, on or before ${formatDate(p.deliverByDate)}` },
    { name: "Maximum order value", value: `${formatINR(p.maxTotalPaise)} all-inclusive (tax and delivery)` },
    { name: "Maximum advance payment", value: `${p.maxAdvancePercent}% of order value` },
    { name: "Manufacturer warranty", value: p.requireWarranty ? "Required" : "Not required" },
    { name: "GST invoice", value: p.requireGstInvoice ? "Required" : "Not required" },
    { name: "Award", value: `Lowest all-inclusive total among eligible quotations; at least ${p.minEligibleSuppliers} eligible supplier(s) required` },
  ];
}

export function deterministicRfq(title: string, p: Policy, closesAt: string | null): RfqDocument {
  return {
    title: `Request for Quotation: ${title}`,
    introduction: `We invite your sealed quotation for the supply described below. All invited suppliers receive the same requirements and deadline. Quotations are checked against the commercial terms listed here.`,
    scopeOfSupply: [`Supply of ${p.quantity} × ${p.itemDescription}`, `Delivery to ${p.deliveryCity} on or before ${formatDate(p.deliverByDate)}`],
    technicalRequirements: p.itemDescription.split(",").map((s, i) => { const [k, ...v] = s.split(":"); return v.length ? { name: k!.trim(), value: v.join(":").trim() } : { name: i === 0 ? "Item" : "Requirement", value: s.trim() }; }),
    commercialTerms: commercialRows(p),
    evaluationMethod: ["Each quotation is checked rule by rule against these terms.", "Eligible quotations are ranked by all-inclusive total price.", "A finance approver must approve the award before any purchase order is issued."],
    submissionInstructions: ["Submit through your private ThirdBid link. No account is required.", `Bidding closes ${closesAt ? new Date(closesAt).toUTCString() : "at the deadline shown on your link"}. Late submissions are rejected.`, "You may revise your quotation until the deadline; your latest revision counts."],
    notes: ["Prices are sealed: the buyer sees them only after bidding closes.", "Sandbox procurement: no real order or payment is created."],
    ai: null,
  };
}

export function insightFacts(view: BuyerRfqViewV2): RfqInsights["facts"] {
  return (view.results ?? []).map((r) => ({
    supplier: r.name,
    totalPaise: r.latest?.totalPaise ?? null,
    advancePercent: r.latest?.fields.advancePercent ?? null,
    eligibility: r.latest?.eligibility ?? "NO_BID",
    failedRules: (r.latest?.findings ?? []).filter((f) => f.status !== "PASS").map((f) => f.rule),
    revisions: r.versions.length,
  }));
}

export function deterministicInsights(view: BuyerRfqViewV2): RfqInsights {
  const facts = insightFacts(view);
  const eligible = facts.filter((f) => f.eligibility === "ELIGIBLE");
  const d = view.decision;
  const winner = d?.status === "RECOMMENDED" ? view.results?.find((r) => r.latest?.id === d.bidVersionId) : undefined;
  const revised = facts.filter((f) => f.revisions > 1).map((f) => f.supplier);
  return {
    facts,
    comparisonSummary: `${facts.filter((f) => f.eligibility !== "NO_BID").length} of ${facts.length} invited suppliers quoted; ${eligible.length} met every rule.${revised.length ? ` Revised before close: ${revised.join(", ")}.` : ""}`,
    decisionSummary: d?.status === "RECOMMENDED" && winner?.latest
      ? `${winner.name} has the lowest eligible total, ${formatINR(winner.latest.totalPaise)}, with ${winner.latest.fields.advancePercent}% advance (${formatINR(winner.latest.advancePaise)} upfront). Finance approval is required before a purchase order is issued.`
      : `No award is possible: ${d?.status === "HOLD" ? d.message : "bidding has not produced a recommendation."}`,
    pointsToReview: facts.filter((f) => f.eligibility !== "ELIGIBLE" && f.eligibility !== "NO_BID").map((f) => `${f.supplier}: ${f.eligibility === "INELIGIBLE" ? "failed" : "unresolved"} ${f.failedRules.join(", ")}`),
    ai: null,
  };
}

// ---------------- 8 + 9. supplier violation explanations and counteroffer ----------------
/** Deterministic compliant counteroffer: smallest edits that satisfy failing/unknown rules. */
export function computeCounteroffer(p: Policy, v: BidVersion): SupplierAssist["counteroffer"] {
  const changes: NonNullable<SupplierAssist["counteroffer"]>["changes"] = [];
  const f = v.fields;
  let unit = f.unitPricePaise, adv = f.advancePercent;
  for (const x of v.findings) {
    if (x.status === "PASS") continue;
    if (x.rule === "ADVANCE") { adv = p.maxAdvancePercent; changes.push({ field: "advancePercent", from: f.advancePercent, to: adv, reason: `Buyer allows up to ${p.maxAdvancePercent}% advance` }); }
    if (x.rule === "DELIVERY") changes.push({ field: "arrivalDate", from: f.arrivalDate, to: p.deliverByDate, reason: `Arrival must be on or before ${formatDate(p.deliverByDate)}` });
    if (x.rule === "TOTAL") {
      unit = Math.floor(p.maxTotalPaise / p.quantity / 100) * 100; // whole rupees, never above the cap
      changes.push({ field: "unitPricePaise", from: f.unitPricePaise, to: unit, reason: `Total must not exceed ${formatINR(p.maxTotalPaise)} for ${p.quantity} units` });
    }
    if (x.rule === "SPEC") changes.push({ field: "matchesSpecAndQuantity", from: f.matchesSpecAndQuantity, to: true, reason: "Only if you can supply exactly the requested specification and quantity" });
    if (x.rule === "WARRANTY") changes.push({ field: "manufacturerWarranty", from: f.manufacturerWarranty, to: true, reason: "Only if the manufacturer warranty is actually included" });
    if (x.rule === "INVOICE") changes.push({ field: "gstInvoice", from: f.gstInvoice, to: true, reason: "Only if you will issue a GST invoice" });
  }
  if (!changes.length) return null;
  const total = unit * p.quantity;
  return { changes, resultingTotalPaise: total, resultingAdvancePaise: Math.floor((total * adv) / 100) };
}

export function deterministicAssist(p: Policy, v: BidVersion | null): SupplierAssist {
  if (!v) return { revision: null, overall: "Submit a quotation to see how it compares with the buyer's rules.", explanations: [], counteroffer: null, ai: null };
  const failing = v.findings.filter((x) => x.status !== "PASS");
  return {
    revision: v.revision,
    overall: failing.length ? `Your revision ${v.revision} does not yet meet ${failing.length} of the buyer's rules. You can revise before bidding closes; the same rules apply to every supplier.` : `Your revision ${v.revision} meets every rule. The lowest eligible total will be recommended to the buyer's finance approver.`,
    explanations: failing.map((x) => ({ rule: x.rule, explanation: x.message })),
    counteroffer: computeCounteroffer(p, v),
    ai: null,
  };
}


export async function generateRfqDocument(title: string, p: Policy, closesAt: string | null) {
  return deterministicRfq(title,p,closesAt);
}
export async function generateInsights(view: BuyerRfqViewV2) {
  return deterministicInsights(view);
}
export async function generateSupplierAssist(p: Policy, v: BidVersion | null) {
  return deterministicAssist(p,v);
}
export type { BidFields };
