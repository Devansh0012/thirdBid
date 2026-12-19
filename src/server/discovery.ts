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

function keywordFor(policy: Pick<Policy, "itemDescription">): string {
  const d = policy.itemDescription.toLowerCase();
  if (/macbook|apple|laptop|notebook/.test(d)) return "laptop reseller";
  return d.split(",")[0]!.slice(0, 60);
}

function normalizeDomain(raw: unknown): string | undefined {
  if (typeof raw !== "string" || !raw) return undefined;
  return raw.replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "").toLowerCase().slice(0, 120);
}

/** Narrow an unknown Crustdata payload to candidates. Tolerates shape drift. */
export function narrowCrustdata(payload: unknown, policy: Pick<Policy, "deliveryCity">): Candidate[] {
  const root = payload as Record<string, unknown> | null;
  const list = Array.isArray(root?.companies) ? root!.companies : Array.isArray(root?.results) ? root!.results : Array.isArray(payload) ? payload : [];
  const out: Candidate[] = [];
  for (const item of list as unknown[]) {
    if (!item || typeof item !== "object") continue;
    const c = item as Record<string, unknown>;
    const name = [c.company_name, c.name].find((v) => typeof v === "string" && v.trim()) as string | undefined;
    if (!name) continue;
    const id = c.company_id ?? c.id;
    const domain = normalizeDomain(c.company_website_domain ?? c.website ?? c.domain ?? c.company_website);
    const reasons = ["Crustdata Company Search match"];
    const hq = [c.hq_city, c.headquarters, c.location].find((v) => typeof v === "string") as string | undefined;
    if (hq && hq.toLowerCase().includes(policy.deliveryCity.toLowerCase())) reasons.push(`Headquartered in ${policy.deliveryCity}`);
    if (typeof c.linkedin_industry === "string") reasons.push(`Industry: ${c.linkedin_industry}`);
    out.push({ name: name.slice(0, 120), domain, crustdataId: id != null ? String(id).slice(0, 64) : undefined, source: "crustdata", reasons });
    if (out.length >= 8) break;
  }
  return out;
}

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
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 6000);
  try {
    const res = await (opts.fetchImpl ?? fetch)("https://api.crustdata.com/screener/company/search", {
      method: "POST",
      headers: { Authorization: `Token ${apiKey}`, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        filters: [
          { filter_type: "REGION", type: "in", value: ["India"] },
          { filter_type: "KEYWORD", type: "in", value: [keywordFor(policy)] },
        ],
        page: 1,
      }),
      signal: ctrl.signal,
    });
    if (!res.ok) {
      console.info(JSON.stringify({ event: "discovery", outcome: "http_error", status: res.status }));
      return fallback(`provider returned ${res.status}`);
    }
    const candidates = narrowCrustdata(await res.json(), policy);
    console.info(JSON.stringify({ event: "discovery", outcome: "ok", count: candidates.length }));
    if (!candidates.length) return fallback("provider returned no matches");
    return {
      provider: "crustdata",
      label: "Live Crustdata Company Search results. Listing does not prove stock or reseller status; quotes in this demo are simulated.",
      candidates,
    };
  } catch (e) {
    console.info(JSON.stringify({ event: "discovery", outcome: (e as Error).name === "AbortError" ? "timeout" : "error" }));
    return fallback("provider unavailable");
  } finally {
    clearTimeout(timer);
  }
}
