/**
 * Discovery adapter (T3, nora). Suggests supplier candidates; never sends outreach.
 * Live: Crustdata Company Search when CRUSTDATA_API_KEY is set (server-side only).
 * Otherwise, or on timeout/error: clearly labeled fictional fixtures.
 * A directory entry cannot prove stock or authorized-reseller status.
 */
import type { Candidate, CandidatesResponse, Policy } from "@/lib/contract";

export const FICTIONAL_CANDIDATES: Candidate[] = [
  { name: "Supplier A — Northwind Devices (fictional)", domain: "northwind-devices.example", source: "fictional", reasons: ["Fictional demo supplier", "Sells Apple laptops in Bengaluru"] },
  { name: "Supplier B — Indus Tech Traders (fictional)", domain: "indus-tech.example", source: "fictional", reasons: ["Fictional demo supplier", "B2B IT hardware reseller"] },
  { name: "Supplier C — Deccan Computers (fictional)", domain: "deccan-computers.example", source: "fictional", reasons: ["Fictional demo supplier", "Enterprise laptop distributor"] },
  { name: "Supplier D — Malabar Systems (fictional)", domain: "malabar-systems.example", source: "fictional", reasons: ["Fictional demo supplier", "Corporate IT procurement partner"] },
];

type FetchLike = typeof fetch;
const BASE = "https://api.crustdata.com";
const API_VERSION = "2025-11-01";
const SEARCH_FIELDS = [
  "crustdata_company_id", "basic_info.name", "basic_info.primary_domain", "basic_info.description",
  "locations.headquarters", "locations.city", "locations.country", "taxonomy.professional_network_industry",
];

function headers(apiKey: string) {
  return { Authorization: `Bearer ${apiKey}`, "x-api-version": API_VERSION, "Content-Type": "application/json", Accept: "application/json" };
}

/** Search query for the requested item, e.g. "Apple MacBook laptop reseller IT hardware distributor". */
export function searchQueryFor(policy: Pick<Policy, "itemDescription">): string {
  const d = policy.itemDescription.toLowerCase();
  if (/macbook|apple/.test(d)) return "Apple MacBook laptop reseller IT hardware distributor";
  if (/laptop|notebook/.test(d)) return "laptop reseller IT hardware distributor";
  return `${policy.itemDescription.split(",")[0]!.slice(0, 60)} supplier distributor`;
}

function normalizeDomain(raw: unknown): string | undefined {
  if (typeof raw !== "string" || !raw) return undefined;
  return raw.replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "").toLowerCase().slice(0, 120);
}

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** Narrow an unknown Crustdata company record (search result or identify company_data). */
export function narrowCompany(item: unknown, policy: Pick<Policy, "deliveryCity">, reason: string): Candidate | null {
  const c = obj(item);
  const basic = obj(c.basic_info);
  const loc = obj(c.locations);
  const tax = obj(c.taxonomy);
  const name = str(basic.name) ?? str(c.company_name) ?? str(c.name);
  if (!name) return null;
  const id = c.crustdata_company_id ?? basic.crustdata_company_id ?? c.company_id;
  const reasons = [reason];
  const hq = str(loc.headquarters) ?? str(loc.city);
  if (hq) reasons.push(hq.toLowerCase().includes(policy.deliveryCity.toLowerCase()) || (policy.deliveryCity === "Bengaluru" && /bangalore/i.test(hq)) ? `HQ in ${policy.deliveryCity}` : `HQ: ${hq.slice(0, 60)}`);
  const industry = str(tax.professional_network_industry) ?? (Array.isArray(basic.industries) ? str(basic.industries[0]) : undefined);
  if (industry) reasons.push(`Industry: ${industry.slice(0, 60)}`);
  return {
    name: name.slice(0, 120),
    domain: normalizeDomain(basic.primary_domain ?? basic.website ?? c.company_website_domain ?? c.domain),
    crustdataId: id != null && (typeof id === "number" || typeof id === "string") ? String(id).slice(0, 64) : undefined,
    source: "crustdata",
    reasons,
  };
}

/** Narrow a Company Search payload to candidates. Tolerates shape drift. */
export function narrowCrustdata(payload: unknown, policy: Pick<Policy, "deliveryCity">): Candidate[] {
  const root = obj(payload);
  const list = Array.isArray(root.companies) ? root.companies : Array.isArray(payload) ? payload : [];
  const out: Candidate[] = [];
  const seen = new Set<string>();
  for (const item of list as unknown[]) {
    const c = narrowCompany(item, policy, "Crustdata Company Search match");
    if (!c) continue;
    const key = (c.domain ?? c.name).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(c);
    if (out.length >= 8) break;
  }
  return out;
}

const log = (event: string, outcome: string, extra: Record<string, unknown> = {}) => console.info(JSON.stringify({ event, outcome, ...extra }));

export async function discoverCandidates(
  policy: Pick<Policy, "itemDescription" | "deliveryCity">,
  opts: { apiKey?: string; fetchImpl?: FetchLike; timeoutMs?: number } = {},
): Promise<CandidatesResponse> {
  const apiKey = opts.apiKey ?? process.env.CRUSTDATA_API_KEY;
  const fallback = (why: string): CandidatesResponse => ({
    provider: "fictional",
    label: `Fictional demo suppliers — ${why}. Not real companies; no outreach is sent.`,
    candidates: FICTIONAL_CANDIDATES,
  });
  if (!apiKey) return fallback("live discovery not configured");

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 12000);
  try {
    const res = await (opts.fetchImpl ?? fetch)(`${BASE}/company/search`, {
      method: "POST",
      headers: headers(apiKey),
      body: JSON.stringify({
        search: { query: searchQueryFor(policy), mode: "hybrid" },
        filters: { field: "locations.country", type: "in", value: ["India"] },
        fields: SEARCH_FIELDS,
        limit: 10,
      }),
      signal: ctrl.signal,
    });
    if (!res.ok) { log("discovery", "http_error", { status: res.status }); return fallback(`provider returned ${res.status}`); }
    const candidates = narrowCrustdata(await res.json(), policy);
    log("discovery", "ok", { count: candidates.length });
    if (!candidates.length) return fallback("provider returned no matches");
    return {
      provider: "crustdata",
      label: "Live Crustdata Company Search results. A listing does not prove stock or reseller status. Quotes in this demo are simulated; no outreach is sent.",
      candidates,
    };
  } catch (e) {
    log("discovery", (e as Error).name === "AbortError" ? "timeout" : "error");
    return fallback("provider unavailable");
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Company Identify for a supplier the buyer adds manually (domain preferred, else name).
 * Returns null when not configured, unmatched or on error; the buyer can still add the supplier manually.
 */
export async function identifyCompany(
  input: { domain?: string; name?: string },
  policy: Pick<Policy, "deliveryCity">,
  opts: { apiKey?: string; fetchImpl?: FetchLike; timeoutMs?: number } = {},
): Promise<{ candidate: Candidate; confidence: number } | null> {
  const apiKey = opts.apiKey ?? process.env.CRUSTDATA_API_KEY;
  const domain = normalizeDomain(input.domain);
  const name = input.name?.trim();
  if (!apiKey || (!domain && !name)) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 6000);
  try {
    const res = await (opts.fetchImpl ?? fetch)(`${BASE}/company/identify`, {
      method: "POST",
      headers: headers(apiKey),
      body: JSON.stringify(domain ? { domains: [domain] } : { names: [name], exact_match: false }),
      signal: ctrl.signal,
    });
    if (!res.ok) { log("identify", "http_error", { status: res.status }); return null; }
    const body: unknown = await res.json();
    const first = obj(Array.isArray(body) ? body[0] : undefined);
    const matches = Array.isArray(first.matches) ? first.matches : [];
    const best = obj(matches[0]);
    const candidate = narrowCompany(best.company_data, policy, domain ? "Crustdata Identify match on domain" : "Crustdata Identify match on name");
    const confidence = typeof best.confidence_score === "number" ? best.confidence_score : 0;
    log("identify", candidate ? "ok" : "no_match");
    return candidate ? { candidate, confidence } : null;
  } catch (e) {
    log("identify", (e as Error).name === "AbortError" ? "timeout" : "error");
    return null;
  } finally {
    clearTimeout(timer);
  }
}
