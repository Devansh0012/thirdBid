import { describe, expect, it, vi } from "vitest";
import { discoverCandidates, narrowCrustdata } from "@/server/discovery";

const policy = { itemDescription: "15-inch MacBook Air M5, 24 GB RAM, 512 GB SSD", deliveryCity: "Bengaluru" };

describe("discoverCandidates", () => {
  it("falls back to labeled fictional suppliers with no key", async () => {
    const r = await discoverCandidates(policy, { apiKey: "" });
    expect(r.provider).toBe("fictional");
    expect(r.label).toMatch(/Fictional/);
    expect(r.candidates.every((c) => c.source === "fictional" && c.domain?.endsWith(".example"))).toBe(true);
  });

  it("case 15: provider failure yields labeled fallback", async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new Error("network down"));
    const r = await discoverCandidates(policy, { apiKey: "k", fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(r.provider).toBe("fictional");
    expect(r.label).toMatch(/unavailable/);
  });

  it("maps a mocked Crustdata payload and keeps source + id", async () => {
    const payload = { companies: [{ company_id: 42, company_name: "Example Corp", company_website_domain: "https://www.example.com/", hq_city: "Bengaluru, India" }, { foo: 1 }] };
    const fetchImpl = vi.fn().mockResolvedValue(new Response(JSON.stringify(payload), { status: 200 }));
    const r = await discoverCandidates(policy, { apiKey: "k", fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(r.provider).toBe("crustdata");
    expect(r.candidates).toEqual([{ name: "Example Corp", domain: "example.com", crustdataId: "42", source: "crustdata", reasons: ["Crustdata Company Search match", "Headquartered in Bengaluru"] }]);
    expect(narrowCrustdata("garbage", policy)).toEqual([]);
  });
});
