import { afterEach, describe, expect, it } from "vitest";
import type { BidVersion, BuyerRfqViewV2, Policy } from "@/lib/contract";
import { numbersAreGrounded, setAiParserForTests } from "@/server/ai/client";
import { computeCounteroffer, generateInsights, generateRfqDocument, generateSupplierAssist } from "@/server/ai/documents";
import { evaluateBid } from "@/server/evaluator";

afterEach(() => setAiParserForTests(undefined));
const P: Policy = { itemDescription: "steel storage racks, Load: 500 kg per shelf", quantity: 40, deliveryCity: "Chennai", deliverByDate: "2027-01-15", maxTotalPaise: 40 * 12_000 * 100, maxAdvancePercent: 25, requireWarranty: true, requireGstInvoice: true, minEligibleSuppliers: 2 };
const version = (fields: BidVersion["fields"], revision = 1): BidVersion => ({ id: `v${revision}`, revision, submittedAt: "2026-12-19T09:00:00Z", fields, ...evaluateBid(P, fields) });
const bad = version({ matchesSpecAndQuantity: true, unitPricePaise: 13_000_00, arrivalDate: "2027-01-20", advancePercent: 50, manufacturerWarranty: null, gstInvoice: true });

describe("counteroffer (code, not AI)", () => {
  it("fixes every failing term with the smallest compliant values", () => {
    const co = computeCounteroffer(P, bad)!;
    expect(co.changes.map((c) => [c.field, c.to])).toEqual([["unitPricePaise", 12_000_00], ["arrivalDate", "2027-01-15"], ["advancePercent", 25], ["manufacturerWarranty", true]]);
    expect(co.resultingTotalPaise).toBe(P.maxTotalPaise);
    expect(co.resultingAdvancePaise).toBe(Math.floor((P.maxTotalPaise * 25) / 100));
    const fixed = evaluateBid(P, { ...bad.fields, unitPricePaise: 12_000_00, arrivalDate: "2027-01-15", advancePercent: 25, manufacturerWarranty: true });
    expect(fixed.eligibility).toBe("ELIGIBLE"); // applying the suggestion really makes it compliant
  });
});

describe("grounding guard", () => {
  it("accepts only figures present in the facts", () => {
    expect(numbersAreGrounded("Total ₹4,80,000 with 25% advance by 15 Jan 2027", ["₹4,80,000", "25%", "15 Jan 2027", "2027"])).toBe(true);
    expect(numbersAreGrounded("Total ₹4,50,000", ["₹4,80,000"])).toBe(false);
    expect(numbersAreGrounded("a 10% discount", ["25%"])).toBe(false);
  });
});

describe("C6.4 deterministic documents", () => {
  it("supplier assist: ignores even plausible AI prose and rejects invented figures", async () => {
    setAiParserForTests(async () => ({ output_parsed: { overall: "Revise the advance to 25% and arrival to meet the deadline.", explanations: [{ rule: "ADVANCE", explanation: "The buyer allows up to 25% advance." }] } }));
    const ok = await generateSupplierAssist(P, bad);
    expect(ok.ai).toBeNull();
    expect(ok.counteroffer?.changes.length).toBe(4);
    setAiParserForTests(async () => ({ output_parsed: { overall: "Offer a 10% discount to win.", explanations: [] } }));
    const rejected = await generateSupplierAssist(P, bad);
    expect(rejected.ai).toBeNull();
    expect(rejected.explanations.map((e) => e.rule).sort()).toEqual(["ADVANCE", "DELIVERY", "TOTAL", "WARRANTY"]);
  });

  it("RFQ document: commercial terms always come from the frozen policy", async () => {
    setAiParserForTests(async () => ({ output_parsed: { title: "RFQ: Storage racks", introduction: "We invite quotations.", scopeOfSupply: ["Supply and installation of racks"], technicalRequirements: [{ name: "Load", value: "500 kg per shelf" }], evaluationMethod: ["Lowest eligible total"], submissionInstructions: ["Use your private link"], notes: [] } }));
    const doc = await generateRfqDocument("Racks", P, "2026-12-20T10:00:00Z");
    expect(doc.ai).toBeNull();
    expect(doc.commercialTerms.find((t) => t.name === "Maximum advance payment")?.value).toBe("25% of order value");
    setAiParserForTests(async () => ({ output_parsed: { title: "RFQ", introduction: "Budget is ₹99,99,999.", scopeOfSupply: [], technicalRequirements: [], evaluationMethod: [], submissionInstructions: [], notes: [] } }));
    expect((await generateRfqDocument("Racks", P, null)).ai).toBeNull();
  });

  it("insights never change the system decision and fall back when AI is unavailable", async () => {
    const good = version({ matchesSpecAndQuantity: true, unitPricePaise: 11_500_00, arrivalDate: "2027-01-10", advancePercent: 20, manufacturerWarranty: true, gstInvoice: true });
    const view = { id: "r", title: "Racks", state: "CLOSED", policy: P, results: [
      { supplierId: "s1", name: "Rack Co (fictional)", domain: null, source: "fictional", versions: [good], latest: good },
      { supplierId: "s2", name: "Shelf Ltd (fictional)", domain: null, source: "fictional", versions: [bad], latest: bad },
    ], decision: { status: "HOLD", reasons: ["INSUFFICIENT_ELIGIBLE"], eligibleCount: 1, message: "Only 1 eligible suppliers. Need 2." } } as unknown as BuyerRfqViewV2;
    let attempts=0;
    setAiParserForTests(async()=>{ attempts++; return {output_parsed:null}; });
    const r = await generateInsights(view);
    expect(attempts).toBe(0);
    expect(r.ai).toBeNull();
    expect(r.decisionSummary).toMatch(/No award is possible/);
    expect(r.facts.map((f) => f.eligibility)).toEqual(["ELIGIBLE", "INELIGIBLE"]);
  });
});

describe("supplier assist wording (QA 19 Dec)", () => {
  it("sends no supplier material or policy to the model", async () => {
    let sent = "";
    setAiParserForTests(async ({ input }) => { sent = input; return { output_parsed: { overall: "Revise the advance payment to 25%.", explanations: [] } }; });
    await generateSupplierAssist(P, bad);
    await generateRfqDocument("Racks",P,null);
    expect(sent).toBe("");
    expect(sent).not.toMatch(/advancePercent|unitPricePaise|arrivalDate|manufacturerWarranty/);
  });
});
