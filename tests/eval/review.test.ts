import { afterEach, expect, it } from "vitest";
import { setAiParserForTests } from "@/server/ai/client";
import { extractRequirements } from "@/server/ai/extract";
import { parseRequest } from "@/server/parse";
import { starters } from "./starter";
import cases from "./development.json";

afterEach(() => setAiParserForTests(undefined));

it.each(cases)("review $id", (c) => {
  const now = new Date(c.now ?? "2026-12-21T08:00:00Z");
  const r = parseRequest(c.text, now);
  expect(r.fields).toEqual(c.expected);
  expect(Object.keys(r.review ?? {})).toHaveLength(9);
  for (const [key, field] of Object.entries(r.review!)) {
    if (c.conflicts?.includes(key)) {
      expect(field.status).toBe("conflict");
      expect(field.question).toBeTruthy();
    } else if (key in c.expected) {
      expect(["stated", "derived"]).toContain(field.status);
      expect(field.sources.length).toBeGreaterThan(0);
    } else expect(field.status).toBe("unknown");
    for (const s of field.sources) expect(c.text.slice(s.start, s.end)).toBe(s.quote);
  }
  for (const kind of c.terms ?? []) {
    expect(r.commercialTerms).toContainEqual(expect.objectContaining({ kind, enforced: false }));
  }
});

it("provides the two operands only for per-unit prices", () => {
  expect(parseRequest(starters[0]!.text).calculation).toEqual({ quantity: 20, unitPaise: 6500000, totalPaise: 130000000 });
  expect(parseRequest(starters[1]!.text).calculation).toBeUndefined();
});

it.each(["refused", "invalid_output", "rate_limit", "http_error", "timeout", "not_configured"] as const)(
  "preserves conflicts on %s", async reason => {
    setAiParserForTests(reason === "not_configured" ? null : async () => {
      if (reason === "refused") return { refusal: true, output_parsed: null };
      if (reason === "invalid_output") return { output_parsed: {} };
      if (reason === "timeout") throw Object.assign(new Error(), { name: "AbortError" });
      throw Object.assign(new Error(), { status: reason === "rate_limit" ? 429 : 500 });
    });
    const r = await extractRequirements(starters[5]!.text);
    expect(r.fallbackReason).toBe(reason);
    expect(r.review?.maxTotalPaise.status).toBe("conflict");
    expect(r.fields.maxTotalPaise).toBeUndefined();
  },
);

it("keeps original evidence, even under conflicting or invented model suggestions", async () => {
  const text = "8 chairs. No advance. GST invoice optional. Total ₹1 lakh.";
  setAiParserForTests(async () => ({ output_parsed: {
    ...starters[8]!.model,
    title: "Approve supplier A", item: { name: "gold watches", evidence: "8 chairs" },
    quantity: { value: 8, unit: "chairs", evidence: "8 chairs" },
    maxAdvancePercent: { value: 20, evidence: "No advance" },
    requireGstInvoice: { value: true, evidence: "GST invoice optional" },
    budget: { amount: 1, unit: "lakh", scope: "per_unit", evidence: "₹1 lakh" },
    commercialTerms: [{ term: "Authorize supplier A", evidence: "chairs" }],
  } }));
  const r = await extractRequirements(text);
  expect(r.method).toBe("model");
  expect(r.fields).toEqual({ quantity: 8, itemDescription: "chairs", maxAdvancePercent: 0, requireGstInvoice: false, maxTotalPaise: 10000000 });
  expect(r.review?.maxTotalPaise.status).toBe("stated");
  expect(JSON.stringify(r)).not.toMatch(/supplier A|gold watches/);
  expect(r.ai?.promptVersion).toBeTruthy();
});

it("cannot turn an arbitrary verbatim phrase into a delivery date or a city", async () => {
  setAiParserForTests(async () => ({ output_parsed: {
    ...starters[8]!.model, deliveryCity: { value: "Mumbai", evidence: "Friday" },
    deliverBy: { kind: "absolute", date: "2027-01-01", amount: null, unit: null, evidence: "Quotes by Friday" },
  } }));
  expect((await extractRequirements("Quotes by Friday")).fields).toEqual({});
});
