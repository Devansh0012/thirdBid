import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { setTestDb } from "@/server/db";
import { setAiParserForTests } from "@/server/ai/client";
import { crustdataCall, narrowCompany, setCrustdataFetchForTests } from "@/server/crustdata";
import { discoverForRequest, verifyEvidence } from "@/server/discovery";
import { database } from "../server/pglite";

const ORG = "11111111-1111-4111-8111-111111111111", USER = "22222222-2222-4222-8222-222222222222", REQ = "33333333-3333-4333-8333-333333333333";
const policy = { itemDescription: "ergonomic office chairs, Back: mesh", deliveryCity: "Pune", quantity: 200, deliverByDate: "2027-01-09", maxTotalPaise: 190_000_000, maxAdvancePercent: 20, requireWarranty: true, requireGstInvoice: true, minEligibleSuppliers: 3 };
const company = (id: number, name: string, desc: string, city = "Pune") => ({ crustdata_company_id: id, basic_info: { name, primary_domain: `${name.toLowerCase().replace(/\W+/g, "")}.in`, website: `https://${name.toLowerCase().replace(/\W+/g, "")}.in`, description: desc, professional_network_url: "https://www.linkedin.com/company/x" }, locations: { city, state: "Maharashtra", country: "India" }, taxonomy: { professional_network_industry: "Furniture and Home Furnishings Manufacturing", professional_network_specialities: ["Office chairs", "Workstations"] } });
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers });

beforeAll(async () => {
  const { db } = await database();
  setTestDb(db);
  await db.query("INSERT INTO auth.users(id) VALUES ($1)", [USER]);
  await db.query("INSERT INTO profiles(id,email,full_name) VALUES ($1,'m@x.example','M')", [USER]);
  await db.query("INSERT INTO organizations(id,name,slug) VALUES ($1,'Org','org')", [ORG]);
  await db.query(`INSERT INTO procurement_requests(id,org_id,created_by,title,state,policy_snapshot) VALUES ($1,$2,$3,'Chairs','DRAFT',$4::jsonb)`, [REQ, ORG, USER, JSON.stringify(policy)]);
}, 30_000); // PGlite boot + all migrations can exceed the 10 s default under a parallel full run
afterEach(() => { vi.unstubAllEnvs(); setCrustdataFetchForTests(undefined); setAiParserForTests(undefined); });

describe("crustdata client", () => {
  it("sends documented headers, caches, and serves CACHED without a second call", async () => {
    vi.stubEnv("CRUSTDATA_API_KEY", "secret-test-key");
    const f = vi.fn().mockImplementation(async () => json({ companies: [] }));
    setCrustdataFetchForTests(f as unknown as typeof fetch);
    const a = await crustdataCall("/company/search", { q: 1 }, { ttlMs: 60_000 });
    const b = await crustdataCall("/company/search", { q: 1 }, { ttlMs: 60_000 });
    expect(a.ok && a.status).toBe("LIVE");
    expect(b.ok && b.status).toBe("CACHED");
    expect(f).toHaveBeenCalledTimes(1);
    expect(f.mock.calls[0]![1].headers).toMatchObject({ Authorization: "Bearer secret-test-key", "x-api-version": "2025-11-01" });
  });

  it("retries once on 429/5xx, then returns a sanitized error without the key", async () => {
    vi.stubEnv("CRUSTDATA_API_KEY", "secret-test-key");
    const f = vi.fn().mockImplementation(async () => json({ error: { type: "rate_limit_error", message: "slow down secret-test-key" } }, 429, { "retry-after": "0" }));
    setCrustdataFetchForTests(f as unknown as typeof fetch);
    const r = await crustdataCall("/company/search", { q: 2 }, { ttlMs: 60_000 });
    expect(f).toHaveBeenCalledTimes(2);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toBe("/company/search 429 rate_limit_error");
    expect(JSON.stringify(r)).not.toContain("secret-test-key");
    const g = vi.fn().mockImplementation(async () => json({ error: { type: "authentication_error" } }, 401));
    setCrustdataFetchForTests(g as unknown as typeof fetch);
    await crustdataCall("/company/search", { q: 3 }, { ttlMs: 60_000 });
    expect(g).toHaveBeenCalledTimes(1); // 4xx is not retried
  });

  it("de-duplicates identical in-flight requests", async () => {
    vi.stubEnv("CRUSTDATA_API_KEY", "k");
    const f = vi.fn().mockImplementation(async () => { await new Promise((r) => setTimeout(r, 20)); return json({ ok: 1 }); });
    setCrustdataFetchForTests(f as unknown as typeof fetch);
    await Promise.all([crustdataCall("/company/identify", { d: 9 }, { ttlMs: 0 }), crustdataCall("/company/identify", { d: 9 }, { ttlMs: 0 })]);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("narrows documented company shapes and rejects junk", () => {
    expect(narrowCompany(company(7, "Acme Seating", "We make office chairs"))).toMatchObject({ crustdataId: "7", name: "Acme Seating", domain: "acmeseating.in", city: "Pune", specialities: ["Office chairs", "Workstations"] });
    expect(narrowCompany({ basic_info: { name: "No id" } })).toBeNull();
    expect(narrowCompany("x")).toBeNull();
  });
});

describe("evidence verification", () => {
  const c = narrowCompany(company(1, "Acme Seating", "Manufacturer of ergonomic office chairs and workstations since 1998."))!;
  it("keeps verbatim quotes and drops invented or unsupported claims", () => {
    const kept = verifyEvidence(c, [
      { claim: "Makes ergonomic chairs", field: "description", quote: "ergonomic office chairs" },
      { claim: "Authorized Herman Miller reseller", field: "description", quote: "Manufacturer of ergonomic office chairs" },
      { claim: "Has 500 chairs in stock", field: "description", quote: "500 chairs in stock" },
      { claim: "Pune based", field: "location", quote: "Pune" },
    ]);
    expect(kept.map((k) => k.claim)).toEqual(["Makes ergonomic chairs", "Pune based"]);
  });
});

describe("discoverForRequest", () => {
  it("LIVE search → AI query + verified relevance → persisted; next call returns the saved run as CACHED", async () => {
    vi.stubEnv("CRUSTDATA_API_KEY", "k");
    const f = vi.fn().mockImplementation(async (url: string) => url.endsWith("/autocomplete")
      ? json({ suggestions: [{ value: "Furniture and Home Furnishings Manufacturing" }] })
      : json({ companies: [company(1, "Acme Seating", "Manufacturer of ergonomic office chairs."), company(2, "Far Away Traders", "General trading", "Delhi"), company(1, "Acme Seating", "dup")] }));
    setCrustdataFetchForTests(f as unknown as typeof fetch);
    setAiParserForTests(async ({ format }) => {
      const name = (format as { name: string }).name;
      if (name === "discovery_query") return { output_parsed: { searchQuery: "office chair manufacturer", keywords: ["chairs"], industries: ["Furniture"] } };
      return { output_parsed: { companies: [
        { crustdataId: "1", relevance: "high", evidence: [{ claim: "Makes ergonomic chairs", field: "description", quote: "ergonomic office chairs" }, { claim: "Authorized dealer", field: "description", quote: "authorized dealer" }] },
        { crustdataId: "2", relevance: "low", evidence: [] },
      ] } };
    });
    const r = await discoverForRequest({ orgId: ORG, requestId: REQ, userId: USER, req: policy, refresh: true });
    expect(r.status).toBe("LIVE");
    expect(r.query).toMatchObject({ searchQuery: "office chair manufacturer", industries: ["Furniture and Home Furnishings Manufacturing"], generatedBy: "model" });
    expect(r.candidates.map((c) => c.name)).toEqual(["Acme Seating", "Far Away Traders"]); // de-duplicated, ranked
    expect(r.candidates[0]!.evidence).toEqual([{ claim: "Makes ergonomic chairs", field: "description", quote: "ergonomic office chairs" }]);
    expect(r.candidates[0]!.reasons).toContain("Located in Pune");
    expect(r.searchId).toBeTruthy();
    const search = JSON.parse(f.mock.calls.find((c) => String(c[0]).endsWith("/company/search"))![1].body);
    expect(search.filters.conditions[1]).toEqual({ field: "basic_info.industries", type: "in", value: ["Furniture and Home Furnishings Manufacturing"] });
    const again = await discoverForRequest({ orgId: ORG, requestId: REQ, userId: USER, req: policy });
    expect(again.status).toBe("CACHED");
    expect(again.candidates).toHaveLength(2);
    expect(again.fetchedAt).toBe(r.fetchedAt);
    expect(again).toMatchObject({ retryable: true, cacheAgeSeconds: expect.any(Number) });
  });

  it("returns a retryable outage when the provider fails and nothing is cached", async () => {
    vi.stubEnv("CRUSTDATA_API_KEY", "k");
    setCrustdataFetchForTests(vi.fn().mockRejectedValue(new Error("down")) as unknown as typeof fetch);
    setAiParserForTests(null);
    const r = await discoverForRequest({ orgId: ORG, requestId: REQ, userId: USER, req: { ...policy, itemDescription: "industrial safety helmets" }, refresh: true });
    expect(r).toMatchObject({ status: "UNAVAILABLE", candidates: [], retryable: true });
    expect(r.label).toMatch(/retry/i);
    expect(r.errors[0]).toMatch(/network error|timeout/);
    expect(r.query.generatedBy).toBe("rules");
  });
});

describe("Q3 isolation", () => {
  const ctx = { orgId: ORG, requestId: REQ, userId: USER, req: policy, refresh: true };
  it.each([
    ["EMPTY", { companies: [] }],
    ["UNAVAILABLE", { unexpected: true }],
    ["UNAVAILABLE", { companies: [{ junk: true }] }],
  ] as const)("returns %s for a search with no usable records", async (status, body) => {
    vi.stubEnv("CRUSTDATA_API_KEY", "test");
    setAiParserForTests(null);
    setCrustdataFetchForTests(async () => json(body));
    const r = await discoverForRequest(ctx);
    expect(r).toMatchObject({ status, candidates: [], searchId: null, retryable: true });
    expect(JSON.stringify(r)).not.toMatch(/fictional|Northwind/);
  });

  it("does not fetch or reuse saved live results in explicit demo mode", async () => {
    vi.stubEnv("CRUSTDATA_API_KEY", "test");
    vi.stubEnv("QUOTIENT_DEMO_MODE", "1");
    const f = vi.fn(async () => json({ companies: [] }));
    setCrustdataFetchForTests(f);
    const parser = vi.fn(async () => ({ output_parsed: null }));
    setAiParserForTests(parser);
    const r = await discoverForRequest({ ...ctx, refresh: false });
    expect(r.status).toBe("DEMO");
    expect(r.label).toMatch(/fictional/i);
    expect(r.candidates.length).toBeGreaterThan(0);
    expect(r.candidates.every(c => c.source === "fictional")).toBe(true);
    expect(f).not.toHaveBeenCalled();
    expect(parser).not.toHaveBeenCalled();
  });

  it("disables implicit and production demo fallback even without a key", async () => {
    vi.stubEnv("CRUSTDATA_API_KEY", "");
    setAiParserForTests(null);
    expect(await discoverForRequest(ctx)).toMatchObject({ status: "NOT_CONFIGURED", candidates: [], retryable: false });
    vi.stubEnv("QUOTIENT_DEMO_MODE", "1");
    vi.stubEnv("NODE_ENV", "production");
    expect(await discoverForRequest(ctx)).toMatchObject({ status: "NOT_CONFIGURED", candidates: [] });
  });

  it("skips an older saved DEMO search outside demo mode", async () => {
    vi.stubEnv("CRUSTDATA_API_KEY", "");
    setAiParserForTests(null);
    const { db } = await import("@/server/db");
    await db().query("DELETE FROM supplier_searches WHERE request_id=$1", [REQ]);
    await db().query(`INSERT INTO supplier_searches(org_id,request_id,created_by,data_status,query,result)
      VALUES ($1,$2,$3,'DEMO','{}',$4)`, [ORG,REQ,USER,{status:"DEMO",candidates:[{source:"fictional"}]}]);
    expect(await discoverForRequest({ ...ctx, refresh: false })).toMatchObject({ status: "NOT_CONFIGURED", candidates: [] });
  });
});

it("Q3 never relays arbitrary upstream error types or credentials", async () => {
  vi.stubEnv("CRUSTDATA_API_KEY", "testcredential");
  setCrustdataFetchForTests(async () => json({ error: { type: "testcredential" } }, 403));
  const log = vi.spyOn(console, "info").mockImplementation(() => {});
  try {
    const r = await crustdataCall("/company/search", { q: "redacted" }, { ttlMs: 0 });
    expect(JSON.stringify([r, log.mock.calls])).not.toContain("testcredential");
  } finally { log.mockRestore(); }
});
