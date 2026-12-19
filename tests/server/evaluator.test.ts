import { expect, it } from "vitest";
import { evaluateBid } from "@/server/evaluator";
import { bid, policy } from "./fixture";

it("05–06 reports the advance conflict and keeps the total after correction", () => {
  const first = evaluateBid(policy, { ...bid, advancePercent: 100 });
  expect(first.eligibility).toBe("INELIGIBLE");
  expect(first.findings).toContainEqual(expect.objectContaining({
    rule: "ADVANCE", status: "FAIL", actual: 100, expected: "<= 30%",
  }));
  expect(first.totalPaise).toBe(520_000_000);
  expect(evaluateBid(policy, bid)).toMatchObject({
    eligibility: "ELIGIBLE", advancePaise: 156_000_000, totalPaise: first.totalPaise,
  });
});

it("08 accepts all inclusive limits", () => {
  const result = evaluateBid(policy, { ...bid, unitPricePaise: 12_000_000, arrivalDate: policy.deliverByDate });
  expect(result.findings.map(f => f.status)).toEqual(Array(6).fill("PASS"));
});

it("09 reports every violation and FAIL takes priority over UNKNOWN", () => {
  const result = evaluateBid(policy, { ...bid, advancePercent: 31, arrivalDate: "2026-12-30", manufacturerWarranty: false, gstInvoice: null });
  expect(result.eligibility).toBe("INELIGIBLE");
  expect(result.findings.filter(f => f.status === "FAIL").map(f => f.rule)).toEqual(["DELIVERY", "ADVANCE", "WARRANTY"]);
});

it("10 requires clarification of undeclared GST invoicing", () => {
  const result = evaluateBid(policy, { ...bid, gstInvoice: null });
  expect(result.eligibility).toBe("NEEDS_CLARIFICATION");
  expect(result.findings).toContainEqual(expect.objectContaining({rule: "INVOICE", status: "UNKNOWN"}));
});

it("formats policy limits and corrections for the supplier", () => {
  const { findings } = evaluateBid(policy, {
    ...bid, unitPricePaise: 12_300_000, advancePercent: 100, arrivalDate: "2026-12-30",
  });
  expect(findings.find(f => f.rule === "TOTAL")).toMatchObject({
    expected: "≤ ₹60,00,000", message: expect.stringContaining("₹1,50,000"),
  });
  expect(findings.find(f => f.rule === "DELIVERY")).toMatchObject({
    expected: "on or before 29 Dec 2026", message: expect.stringContaining("29 Dec 2026"),
  });
  expect(findings.find(f => f.rule === "ADVANCE")?.message).toBe(
    "You requested 100% upfront. This buyer allows up to 30%. Revise to 30% or lower before close."
  );
});
