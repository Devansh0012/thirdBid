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
