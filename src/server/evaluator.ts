import { formatDate, formatINR } from "@/lib/format";
import type { BidFields, BidVersion, Decision, Evaluation, Finding, Policy } from "@/lib/contract";

function declaration(
  fields: BidFields, rule: "SPEC" | "WARRANTY" | "INVOICE",
  field: "matchesSpecAndQuantity" | "manufacturerWarranty" | "gstInvoice",
  label: string, required = true,
): Finding {
  const actual = fields[field];
  const status = !required || actual ? "PASS" : actual === null ? "UNKNOWN" : "FAIL";
  return {
    rule, field, actual, expected: required ? "Yes" : "Optional", status,
    message: !required ? label + " is optional."
      : actual ? label + " confirmed."
      : label + (actual === null ? " is undeclared." : " is required.") + " Confirm if available before close.",
  };
}

export function evaluateBid(policy: Policy, fields: BidFields): Evaluation {
  const totalPaise = fields.unitPricePaise * policy.quantity;
  if (!Number.isSafeInteger(totalPaise)) throw new RangeError("Total exceeds safe integer range");
  const advancePaise = Number(BigInt(totalPaise) * BigInt(fields.advancePercent) / 100n);
  const excess = totalPaise - policy.maxTotalPaise;
  const deadline = formatDate(policy.deliverByDate);
  const late = fields.arrivalDate > policy.deliverByDate;
  const over = fields.advancePercent > policy.maxAdvancePercent;
  const findings: Finding[] = [
    declaration(fields, "SPEC", "matchesSpecAndQuantity", "Specification and quantity"),
    {
      rule: "TOTAL", field: "unitPricePaise", actual: totalPaise,
      expected: "≤ " + formatINR(policy.maxTotalPaise), status: excess > 0 ? "FAIL" : "PASS",
      message: excess > 0
        ? "Your total exceeds the budget by " + formatINR(excess) + ". Reduce the delivered total before close."
        : "Delivered total is within budget.",
    },
    {
      rule: "DELIVERY", field: "arrivalDate", actual: fields.arrivalDate,
      expected: "on or before " + deadline, status: late ? "FAIL" : "PASS",
      message: late ? "You offered delivery on " + formatDate(fields.arrivalDate) + ". Offer arrival by " + deadline + "." : "Arrival meets the deadline.",
    },
    {
      rule: "ADVANCE", field: "advancePercent", actual: fields.advancePercent,
      expected: "<= " + policy.maxAdvancePercent + "%", status: over ? "FAIL" : "PASS",
      message: over ? `You requested ${fields.advancePercent}% upfront. This buyer allows up to ${policy.maxAdvancePercent}%. Revise to ${policy.maxAdvancePercent}% or lower before close.`
        : "Advance is within policy.",
    },
    declaration(fields, "WARRANTY", "manufacturerWarranty", "Manufacturer warranty", policy.requireWarranty),
    declaration(fields, "INVOICE", "gstInvoice", "GST invoice", policy.requireGstInvoice),
  ];
  const eligibility = findings.some(f => f.status === "FAIL") ? "INELIGIBLE"
    : findings.some(f => f.status === "UNKNOWN") ? "NEEDS_CLARIFICATION" : "ELIGIBLE";
  return { totalPaise, advancePaise, eligibility, findings };
}

type Offer = Pick<BidVersion, "id" | "revision" | "fields"> & { supplierId: string };

export function decide(policy: Policy, latestVersions: readonly Offer[]): Decision {
  const distinct = new Map<string, Offer>();
  for (const offer of latestVersions) {
    if ((distinct.get(offer.supplierId)?.revision ?? 0) < offer.revision) distinct.set(offer.supplierId, offer);
  }
  const eligible = [...distinct.values()]
    .map(offer => ({ ...offer, ...evaluateBid(policy, offer.fields) }))
    .filter(offer => offer.eligibility === "ELIGIBLE")
    .sort((a, b) => a.totalPaise - b.totalPaise);
  const eligibleCount = eligible.length;
  if (!distinct.size) return { status: "HOLD", reasons: ["NO_BIDS"], eligibleCount, message: "No bids received. Open a fresh round." };
  const winner = eligible[0];
  if (!winner || eligibleCount < policy.minEligibleSuppliers) {
    return { status: "HOLD", reasons: ["INSUFFICIENT_ELIGIBLE"], eligibleCount,
      message: "Only " + eligibleCount + " eligible suppliers. Need " + policy.minEligibleSuppliers + ". Open a fresh round." };
  }
  if (eligible[1]?.totalPaise === winner.totalPaise) {
    return { status: "HOLD", reasons: ["TIE_FOR_LOWEST"], eligibleCount, message: "Lowest eligible totals are tied. Buyer review required." };
  }
  return { status: "RECOMMENDED", eligibleCount, supplierId: winner.supplierId, bidVersionId: winner.id, totalPaise: winner.totalPaise };
}
