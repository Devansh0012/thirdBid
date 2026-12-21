/**
 * Crustdata API client (nora). Endpoints per https://docs.crustdata.com (x-api-version 2025-11-01):
 *   POST /company/search, /company/identify, /company/enrich, /company/search/autocomplete, /person/search
 * - Server-only Bearer key (CRUSTDATA_API_KEY); never logged.
 * - Cache in provider_cache (fresh → CACHED without a call; stale copy served if the live call fails).
 * - In-flight de-duplication, per-call timeout, one bounded retry on 429/5xx/network (honours Retry-After ≤ 3 s).
 * - Errors are sanitized to "endpoint status type".
 */
import { createHash } from "node:crypto";
import { db } from "@/server/db";

const BASE = "https://api.crustdata.com";
const API_VERSION = "2025-11-01";
type FetchLike = typeof fetch;

export type CallOk<T> = { ok: true; data: T; status: "LIVE" | "CACHED"; fetchedAt: string; refreshFailed?: boolean };
export type CallFail = { ok: false; error: string; httpStatus?: number };
export type CallResult<T> = CallOk<T> | CallFail;

let fetchOverride: FetchLike | undefined;
export function setCrustdataFetchForTests(f: FetchLike | undefined) {
  if (process.env.NODE_ENV !== "test") throw new Error("Test only");
  fetchOverride = f;
}
export const crustdataConfigured = () => !!process.env.CRUSTDATA_API_KEY?.trim();

const inflight = new Map<string, Promise<CallResult<unknown>>>();
const log = (endpoint: string, outcome: string, extra: Record<string, unknown> = {}) =>
  console.info(JSON.stringify({ event: "crustdata", endpoint, outcome, ...extra }));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function cacheGet(key: string): Promise<{ payload: unknown; fetchedAt: string } | null> {
  try {
    const [row] = await db().query<{ payload: unknown; fetched_at: string | Date }>("SELECT payload, fetched_at FROM provider_cache WHERE key=$1", [key]);
    return row ? { payload: row.payload, fetchedAt: new Date(row.fetched_at).toISOString() } : null;
  } catch { return null; }
}
async function cachePut(key: string, endpoint: string, payload: unknown) {
  try {
    await db().query(`INSERT INTO provider_cache(key, provider, endpoint, payload, fetched_at) VALUES ($1,'crustdata',$2,$3::jsonb,now())
      ON CONFLICT (key) DO UPDATE SET payload=excluded.payload, fetched_at=excluded.fetched_at`, [key, endpoint, JSON.stringify(payload)]);
  } catch { /* cache is best-effort */ }
}

export async function crustdataCall<T = unknown>(endpoint: string, body: unknown, opts: { ttlMs: number; timeoutMs?: number; bypassCache?: boolean }): Promise<CallResult<T>> {
  const apiKey = process.env.CRUSTDATA_API_KEY;
  const key = `crustdata:${endpoint}:${createHash("sha256").update(JSON.stringify(body)).digest("hex")}`;
  const cached = await cacheGet(key);
  if (cached && !opts.bypassCache && Date.now() - Date.parse(cached.fetchedAt) < opts.ttlMs) {
    log(endpoint, "cache_hit");
    return { ok: true, data: cached.payload as T, status: "CACHED", fetchedAt: cached.fetchedAt };
  }
  if (!apiKey) return cached ? { ok: true, data: cached.payload as T, status: "CACHED", fetchedAt: cached.fetchedAt } : { ok: false, error: "not configured" };
  const existing = inflight.get(key);
  if (existing) return existing as Promise<CallResult<T>>;

  const run = (async (): Promise<CallResult<T>> => {
    let lastErr: CallFail = { ok: false, error: `${endpoint} failed` };
    for (let attempt = 0; attempt < 2; attempt++) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 12000);
      const t0 = Date.now();
      try {
        const res = await (fetchOverride ?? fetch)(`${BASE}${endpoint}`, {
          method: "POST",
          headers: { Authorization: `Bearer ${apiKey}`, "x-api-version": API_VERSION, "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify(body),
          signal: ctrl.signal,
        });
        if (res.ok) {
          const data = (await res.json()) as T;
          log(endpoint, "ok", { ms: Date.now() - t0, attempt });
          await cachePut(key, endpoint, data);
          return { ok: true, data, status: "LIVE", fetchedAt: new Date().toISOString() };
        }
        const rawType = await res.json().then((j: { error?: { type?: unknown } }) => (typeof j?.error?.type === "string" ? j.error.type : "")).catch(() => "");
        const type = ["rate_limit_error", "authentication_error", "invalid_request_error"].includes(rawType) ? rawType : "";
        lastErr = { ok: false, error: `${endpoint} ${res.status}${type ? ` ${type}` : ""}`, httpStatus: res.status };
        log(endpoint, "http_error", { status: res.status, type, attempt });
        if (!(res.status === 429 || res.status >= 500) || attempt === 1) break;
        const ra = Number(res.headers.get("retry-after"));
        await sleep(Number.isFinite(ra) && ra > 0 ? Math.min(ra * 1000, 3000) : 800);
      } catch (e) {
        const timeout = e instanceof Error && e.name === "AbortError";
        lastErr = { ok: false, error: `${endpoint} ${timeout ? "timeout" : "network error"}` };
        log(endpoint, timeout ? "timeout" : "network_error", { attempt });
        if (attempt === 1) break;
        await sleep(600);
      } finally {
        clearTimeout(timer);
      }
    }
    if (cached) { log(endpoint, "stale_cache_served"); return { ok: true, data: cached.payload as T, status: "CACHED", fetchedAt: cached.fetchedAt, refreshFailed: true }; }
    return lastErr;
  })();
  inflight.set(key, run as Promise<CallResult<unknown>>);
  try { return await run; } finally { inflight.delete(key); }
}

// ---------------- typed helpers ----------------
const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
const strs = (v: unknown) => (Array.isArray(v) ? v.map(str).filter((x): x is string => !!x) : typeof v === "string" ? [v] : []);
export function bareDomain(raw: unknown): string | null {
  const s = str(raw);
  return s ? s.replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "").toLowerCase().slice(0, 120) : null;
}

export type Company = {
  crustdataId: string; name: string; domain: string | null; website: string | null; description: string | null;
  city: string | null; state: string | null; country: string | null; headquarters: string | null;
  industry: string | null; specialities: string[]; linkedinUrl: string | null; employeeRange: string | null;
  headcount: number | null; email: string | null; phone: string | null; yearFounded: number | null;
};

/** Narrow one company record (search result or enrich/identify company_data). */
export function narrowCompany(raw: unknown): Company | null {
  const c = obj(raw), b = obj(c.basic_info), l = obj(c.locations), t = obj(c.taxonomy), h = obj(c.headcount), f = obj(c.funding);
  const name = str(b.name) ?? str(c.name);
  const id = c.crustdata_company_id ?? b.crustdata_company_id;
  if (!name || (typeof id !== "number" && typeof id !== "string")) return null;
  return {
    crustdataId: String(id).slice(0, 20), name: name.slice(0, 160),
    domain: bareDomain(b.primary_domain) ?? bareDomain(b.website), website: str(b.website),
    description: str(b.description)?.slice(0, 1500) ?? null,
    city: str(l.city), state: str(l.state), country: str(l.country), headquarters: str(l.headquarters),
    industry: str(t.professional_network_industry) ?? strs(b.industries)[0] ?? null,
    specialities: strs(t.professional_network_specialities).slice(0, 12),
    linkedinUrl: str(b.professional_network_url), employeeRange: str(b.employee_count_range),
    headcount: typeof h.total === "number" ? h.total : null,
    email: str(f.contact_email), phone: str(f.phone_number),
    yearFounded: typeof b.year_founded === "number" ? b.year_founded : null,
  };
}

export const SEARCH_FIELDS = [
  "crustdata_company_id", "basic_info.name", "basic_info.primary_domain", "basic_info.website", "basic_info.description",
  "basic_info.professional_network_url", "basic_info.year_founded", "locations.city", "locations.state", "locations.country",
  "locations.headquarters", "taxonomy.professional_network_industry", "taxonomy.professional_network_specialities",
];

export async function searchCompanies(p: { query: string; industries: string[]; country?: string; limit?: number; bypassCache?: boolean }) {
  const conditions: unknown[] = [{ field: "locations.country", type: "in", value: [p.country ?? "India"] }];
  if (p.industries.length) conditions.push({ field: "basic_info.industries", type: "in", value: p.industries });
  const body = {
    search: { query: p.query.slice(0, 200), mode: "hybrid" },
    filters: conditions.length === 1 ? conditions[0] : { op: "and", conditions },
    fields: SEARCH_FIELDS,
    limit: p.limit ?? 12,
  };
  const r = await crustdataCall<{ companies?: unknown[] }>("/company/search", body, { ttlMs: 24 * 3600e3, bypassCache: p.bypassCache });
  if (!r.ok) return r;
  if (!Array.isArray(r.data?.companies)) return { ok: false, error: "Invalid search response" } as const;
  const companies = r.data.companies.map(narrowCompany).filter((c): c is Company => !!c);
  if (r.data.companies.length && !companies.length) return { ok: false, error: "Invalid company records" } as const;
  return { ...r, data: companies };
}

/** Validate free-text industry labels against Crustdata's own values (Autocomplete is free). */
export async function validIndustries(labels: string[]): Promise<string[]> {
  const out: string[] = [];
  for (const label of labels.slice(0, 3)) {
    const r = await crustdataCall<{ suggestions?: { value?: unknown }[] }>("/company/search/autocomplete", { field: "basic_info.industries", query: label.slice(0, 60), limit: 5 }, { ttlMs: 7 * 24 * 3600e3, timeoutMs: 6000 });
    if (!r.ok) continue;
    const values = (Array.isArray(r.data?.suggestions) ? r.data.suggestions : []).map((s) => str(s?.value)).filter((v): v is string => !!v);
    const exact = values.find((v) => v.toLowerCase() === label.toLowerCase());
    const close = values.find((v) => v.toLowerCase().includes(label.toLowerCase().split(" ")[0]!));
    const pick = exact ?? close;
    if (pick && !out.includes(pick)) out.push(pick);
  }
  return out;
}

function firstMatch(data: unknown): { company: Company | null; confidence: number } {
  const first = obj(Array.isArray(data) ? data[0] : undefined);
  const m = obj(Array.isArray(first.matches) ? first.matches[0] : undefined);
  return { company: narrowCompany(m.company_data), confidence: typeof m.confidence_score === "number" ? m.confidence_score : 0 };
}

export async function identifyCompany(input: { domain?: string; name?: string }) {
  const domain = bareDomain(input.domain);
  const name = input.name?.trim();
  if (!domain && !name) return { ok: false, error: "no identifier" } as CallFail;
  const r = await crustdataCall("/company/identify", domain ? { domains: [domain] } : { names: [name], exact_match: false }, { ttlMs: 7 * 24 * 3600e3, timeoutMs: 8000 });
  if (!r.ok) return r;
  return { ...r, data: firstMatch(r.data) };
}

export async function enrichCompany(crustdataId: string) {
  const id = Number(crustdataId);
  if (!Number.isSafeInteger(id)) return { ok: false, error: "bad id" } as CallFail;
  const r = await crustdataCall("/company/enrich", { crustdata_company_ids: [id], fields: ["basic_info", "locations", "taxonomy", "headcount", "funding"] }, { ttlMs: 7 * 24 * 3600e3 });
  if (!r.ok) return r;
  return { ...r, data: firstMatch(r.data).company };
}

export type Person = { name: string; title: string | null; profileUrl: string | null; location: string | null };
const CONTACT_TITLES = ["sales", "business development", "key account", "procurement", "channel partner", "enterprise sales"];

/** People in commercial roles at a company (names, titles, public profile URLs). Emails/phones are NOT requested. */
export async function companyContacts(company: { crustdataId: string; domain?: string | null }, limit = 5) {
  const id = Number(company.crustdataId);
  const domain = bareDomain(company.domain);
  if (!domain && !Number.isSafeInteger(id)) return { ok: false, error: "bad id" } as CallFail;
  // Domain filter verified live (19 Dec 2026); company_id kept as a fallback when no domain is known.
  const companyFilter = domain
    ? { field: "experience.employment_details.current.company_website_domain", type: "=", value: domain }
    : { field: "experience.employment_details.current.company_id", type: "=", value: id };
  const body = {
    filters: { op: "and", conditions: [
      companyFilter,
      { op: "or", conditions: CONTACT_TITLES.map((t) => ({ field: "experience.employment_details.current.title", type: "(.)", value: t })) },
    ] },
    fields: ["crustdata_person_id", "basic_profile.name", "basic_profile.current_title", "basic_profile.location", "social_handles.professional_network_identifier.profile_url"],
    limit,
  };
  const r = await crustdataCall<{ profiles?: unknown[] }>("/person/search", body, { ttlMs: 7 * 24 * 3600e3 });
  if (!r.ok) return r;
  const people: Person[] = [];
  for (const raw of Array.isArray(r.data?.profiles) ? r.data.profiles : []) {
    const p = obj(raw), bp = obj(p.basic_profile), loc = obj(bp.location), sh = obj(obj(p.social_handles).professional_network_identifier);
    const name = str(bp.name);
    if (!name) continue;
    people.push({ name: name.slice(0, 120), title: str(bp.current_title)?.slice(0, 160) ?? null, profileUrl: str(sh.profile_url), location: str(loc.raw) ?? ([str(loc.city), str(loc.country)].filter(Boolean).join(", ") || null) });
  }
  return { ...r, data: people };
}

/** Demo discovery is opt-in and cannot be enabled in a production build. */
export function demoMode() {
  return process.env.QUOTIENT_DEMO_MODE === "1" && process.env.NODE_ENV !== "production"
    && process.env.VERCEL_ENV !== "production";
}
