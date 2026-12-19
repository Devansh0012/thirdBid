import { describe, expect, it, vi } from "vitest";
import { discoverCandidates, identifyCompany, narrowCrustdata } from "@/server/discovery";

const policy = { itemDescription: "15-inch MacBook Air M5, 24 GB RAM, 512 GB SSD", deliveryCity: "Bengaluru" };
const asFetch = (f: unknown) => f as typeof fetch;
const json = (body: unknown, status = 200) => vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status }));

describe("discoverCandidates", () => {
  it("falls back to labeled fictional suppliers with no key", async () => {
    const r = await discoverCandidates(policy, { apiKey: "" });
    expect(r.provider).toBe("fictional");
    expect(r.label).toMatch(/Fictional/);
    expect(r.candidates.every((c) => c.source === "fictional" && c.domain?.endsWith(".example"))).toBe(true);
  });

  it("case 15: provider failure yields labeled fallback", async () => {
    const r = await discoverCandidates(policy, { apiKey: "k", fetchImpl: asFetch(vi.fn().mockRejectedValue(new Error("down"))) });
    expect(r.provider).toBe("fictional");
    expect(r.label).toMatch(/unavailable/);
    const r2 = await discoverCandidates(policy, { apiKey: "k", fetchImpl: asFetch(json({ error: "x" }, 429)) });
    expect(r2.label).toMatch(/429/);
  });

  it("calls Company Search per docs and maps the documented response", async () => {
    const payload = { companies: [
      { crustdata_company_id: 633593, basic_info: { name: "Example Systems", primary_domain: "example.in" }, locations: { headquarters: "Bangalore, Karnataka, India" }, taxonomy: { professional_network_industry: "IT Services and IT Consulting" } },
      { crustdata_company_id: 633593, basic_info: { name: "Example Systems", primary_domain: "example.in" } },
      { basic_info: {} },
    ], next_cursor: null, total_count: null };
    const f = json(payload);
    const r = await discoverCandidates(policy, { apiKey: "secret", fetchImpl: asFetch(f) });
    const [url, init] = f.mock.calls[0]!;
    expect(url).toBe("https://api.crustdata.com/company/search");
    expect(init.headers).toMatchObject({ Authorization: "Bearer secret", "x-api-version": "2025-11-01" });
    const body = JSON.parse(init.body);
    expect(body.search.query).toMatch(/MacBook/);
    expect(body.filters).toEqual({ field: "locations.country", type: "in", value: ["India"] });
    expect(r.provider).toBe("crustdata");
    expect(r.candidates).toEqual([{ name: "Example Systems", domain: "example.in", crustdataId: "633593", source: "crustdata", reasons: ["Crustdata Company Search match", "HQ in Bengaluru", "Industry: IT Services and IT Consulting"] }]);
    expect(narrowCrustdata("garbage", policy)).toEqual([]);
  });
});

describe("identifyCompany", () => {
  it("resolves a domain with Company Identify", async () => {
    const f = json([{ matched_on: "serverobotics.com", match_type: "domain", matches: [{ confidence_score: 1, company_data: { crustdata_company_id: 628895, basic_info: { name: "Serve Robotics", primary_domain: "serverobotics.com", industries: ["Technology"] } } }] }]);
    const r = await identifyCompany({ domain: "https://www.serverobotics.com/" }, policy, { apiKey: "k", fetchImpl: asFetch(f) });
    expect(JSON.parse(f.mock.calls[0]![1].body)).toEqual({ domains: ["serverobotics.com"] });
    expect(r).toEqual({ confidence: 1, candidate: { name: "Serve Robotics", domain: "serverobotics.com", crustdataId: "628895", source: "crustdata", reasons: ["Crustdata Identify match on domain", "Industry: Technology"] } });
  });
  it("returns null when unmatched, unconfigured or failing", async () => {
    expect(await identifyCompany({ domain: "x.com" }, policy, { apiKey: "k", fetchImpl: asFetch(json([{ matched_on: "x.com", matches: [] }])) })).toBeNull();
    expect(await identifyCompany({ domain: "x.com" }, policy, { apiKey: "" })).toBeNull();
    expect(await identifyCompany({ name: "Acme" }, policy, { apiKey: "k", fetchImpl: asFetch(json({}, 402)) })).toBeNull();
  });
});
