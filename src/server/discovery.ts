// Use deterministic directory queries. Never send company records or buyer policy to a model.
import type { Candidate, CandidateV3, CandidatesResponseV3, CompanyContact, DataStatus, EnrichResponse, Policy } from "@/lib/contract";
import { db } from "@/server/db";
import { companyContacts, crustdataConfigured, demoMode, enrichCompany, identifyCompany as identifyRaw, searchCompanies, type Company } from "@/server/crustdata";

export const FICTIONAL_CANDIDATES: Candidate[] = [
  { name: "Supplier A — Northwind Devices (fictional)", domain: "northwind-devices.example", source: "fictional", reasons: ["Fictional demo supplier"] },
  { name: "Supplier B — Indus Tech Traders (fictional)", domain: "indus-tech.example", source: "fictional", reasons: ["Fictional demo supplier"] },
  { name: "Supplier C — Deccan Computers (fictional)", domain: "deccan-computers.example", source: "fictional", reasons: ["Fictional demo supplier"] },
  { name: "Supplier D — Malabar Systems (fictional)", domain: "malabar-systems.example", source: "fictional", reasons: ["Fictional demo supplier"] },
];

type Req = Pick<Policy, "itemDescription" | "deliveryCity"> & Partial<Policy> & { category?: string };

// ---------- 4. query generation ----------
export function rulesQuery(req: Req) {
  const head = req.itemDescription.split(/[,:]/)[0]!.trim().slice(0, 80);
  return { searchQuery: `${head} supplier distributor manufacturer`, keywords: head.split(/\s+/).slice(0, 4), industries: [] as string[] };
}
const UNSUPPORTED = /(authori[sz]ed|in stock|inventory|stockist|certified (partner|reseller)|official (partner|reseller)|guarantee)/i;
const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
function fieldText(c: Company, field: string): string {
  switch (field) {
    case "description": return c.description ?? "";
    case "industry": return c.industry ?? "";
    case "specialities": return c.specialities.join(" | ");
    case "name": return c.name;
    case "location": return [c.headquarters, c.city, c.state, c.country].filter(Boolean).join(" | ");
    default: return "";
  }
}
/** Keep only evidence whose quote appears verbatim in the named field and whose claim is supported by it. Exported for tests. */
export function verifyEvidence(c: Company, items: { claim: string; field: string; quote: string }[]) {
  return items.filter((e) => {
    const text = norm(fieldText(c, e.field));
    const q = norm(e.quote);
    if (!q || q.length < 3 || !text.includes(q)) return false;
    if (UNSUPPORTED.test(e.claim) && !UNSUPPORTED.test(e.quote)) return false;
    return true;
  });
}
function toCandidate(c: Company, deliveryCity: string): CandidateV3 {
  const loc = [c.city, c.state, c.country].filter(Boolean).join(", ") || c.headquarters;
  const reasons = ["Crustdata Company Search match"];
  const local = [c.city, c.headquarters].some((x) => x && (x.toLowerCase().includes(deliveryCity.toLowerCase()) || (/bengaluru|bangalore/i.test(deliveryCity) && /bengaluru|bangalore/i.test(x))));
  if (local) reasons.push(`Located in ${deliveryCity}`);
  if (c.industry) reasons.push(`Industry: ${c.industry}`);
  return {
    name: c.name, domain: c.domain ?? undefined, crustdataId: c.crustdataId, source: "crustdata", reasons,
    website: c.website, description: c.description, location: loc ?? null, industry: c.industry, specialities: c.specialities,
    employeeRange: c.employeeRange, companyEmail: c.email, companyPhone: c.phone, linkedinUrl: c.linkedinUrl, relevance: null, evidence: [],
  };
}

const age = (timestamp: string) => Math.max(0, Math.floor((Date.now() - Date.parse(timestamp)) / 1000));

function noResults(status: "NOT_CONFIGURED" | "EMPTY" | "UNAVAILABLE", query: CandidatesResponseV3["query"],
  errors: string[] = [], fetchedAt = new Date().toISOString()): CandidatesResponseV3 {
  const labels = {
    NOT_CONFIGURED: "Supplier search is not configured. Add a supplier manually.",
    EMPTY: "No matching companies. Retry or add a supplier manually.",
    UNAVAILABLE: "Supplier search unavailable. Retry or add a supplier manually.",
  };
  return { status, label: labels[status], query, errors, fetchedAt, cacheAgeSeconds: age(fetchedAt),
    searchId: null, candidates: [], ai: null, retryable: status !== "NOT_CONFIGURED" };
}

export async function discoverForRequest(ctx: { orgId: string; requestId: string; userId: string; req: Req; refresh?: boolean }): Promise<CandidatesResponseV3> {
  const localQuery = { ...rulesQuery(ctx.req), location: ctx.req.deliveryCity, generatedBy: "rules" as const };
  if (demoMode()) return {
    status: "DEMO", label: "Fictional demo suppliers. No outreach is sent.", fetchedAt: new Date().toISOString(),
    cacheAgeSeconds: 0, retryable: false, searchId: null, query: localQuery, ai: null, errors: [],
    candidates: FICTIONAL_CANDIDATES.map(c => ({ ...c, relevance: null, evidence: [] })),
  };
  if (!ctx.refresh) {
    const [saved] = await db().query<{ id: string; result: CandidatesResponseV3; created_at: string | Date }>(
      "SELECT id, result, created_at FROM supplier_searches WHERE org_id=$1 AND request_id=$2 AND data_status IN ('LIVE','CACHED') ORDER BY created_at DESC LIMIT 1", [ctx.orgId, ctx.requestId]);
    if (saved) {
      const r = saved.result;
      if (!r.ai && r.query?.generatedBy === "rules" && ["LIVE","CACHED"].includes(r.status) && r.candidates?.length &&
        r.candidates.every(c => c.source === "crustdata") && Number.isFinite(Date.parse(r.fetchedAt))) {
        return { ...r, searchId: saved.id, status: "CACHED", retryable: true, cacheAgeSeconds: age(r.fetchedAt),
          label: `Saved Crustdata results fetched ${r.fetchedAt}. Refresh to check again.` };
      }
    }
  }
  if (!crustdataConfigured()) return noResults("NOT_CONFIGURED", localQuery);
  const query = localQuery;
  const errors: string[] = [];
  const s = await searchCompanies({query:query.searchQuery,industries:[],bypassCache:ctx.refresh});
  if (!s.ok) return noResults("UNAVAILABLE", query, [s.error]);
  if (s.refreshFailed) errors.push("Refresh failed. Showing previously fetched results.");
  if (!s.data.length) return noResults(s.refreshFailed ? "UNAVAILABLE" : "EMPTY", query, errors, s.fetchedAt);
  const seen = new Set<string>();
  const companies = s.data.filter((c) => { const k = c.domain ?? c.name.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 10);
  const local = (c: CandidateV3) => Number(c.reasons.some(reason => reason.startsWith("Located")));
  const candidates = companies.map(c=>toCandidate(c,ctx.req.deliveryCity)).sort((a,b)=>local(b)-local(a));
  const status: DataStatus = s.status;
  const result: CandidatesResponseV3 = {
    status, retryable: status === "CACHED", cacheAgeSeconds: age(s.fetchedAt), fetchedAt: s.fetchedAt, searchId: null, query, candidates, errors,
    label: `${status === "LIVE" ? "LIVE" : "CACHED"} Crustdata Company Search${status === "CACHED" ? ` (fetched ${s.fetchedAt})` : ""}. A listing does not prove stock, capacity or reseller authorization. No outreach is sent.`,
    ai: null,
  };
  const [row] = await db().query<{ id: string }>(
    "INSERT INTO supplier_searches(org_id, request_id, created_by, data_status, query, result) VALUES ($1,$2,$3,$4,$5::jsonb,$6::jsonb) RETURNING id",
    [ctx.orgId, ctx.requestId, ctx.userId, result.status, JSON.stringify(query), JSON.stringify(result)]);
  return { ...result, searchId: row?.id ?? null };
}

export async function enrichForBuyer(crustdataId: string, includeContacts: boolean, deliveryCity: string): Promise<EnrichResponse> {
  if (demoMode() || !crustdataConfigured()) return { status: demoMode() ? "DEMO" : "NOT_CONFIGURED", fetchedAt: new Date().toISOString(), company: null, contacts: [], contactNote: "Live enrichment is not configured." };
  const e = await enrichCompany(crustdataId);
  if (!e.ok) return { status: "UNAVAILABLE", fetchedAt: new Date().toISOString(), company: null, contacts: [], contactNote: "Enrichment unavailable. Retry later." };
  let contacts: CompanyContact[] = [];
  let contactNote = "Contacts not requested.";
  if (includeContacts) {
    const p = await companyContacts({ crustdataId, domain: e.data?.domain });
    if (p.ok) {
      contacts = p.data;
      contactNote = p.data.length
        ? "People in commercial roles from Crustdata Person Search (public profile data). Business emails/phones need Crustdata Contact Enrich (enterprise) and were not requested. No outreach is sent."
        : "No people in sales/procurement roles found for this company.";
    } else contactNote = `Contact discovery unavailable (${p.error}).`;
  }
  return { status: e.data || contacts.length ? e.status : "EMPTY", fetchedAt: e.fetchedAt, company: e.data ? toCandidate(e.data, deliveryCity) : null, contacts, contactNote };
}

/** Company Identify for a manually added supplier (domain preferred). Null when unmatched/unavailable. */
export async function identifyCompany(input: { domain?: string; name?: string }, policy: Pick<Policy, "deliveryCity">): Promise<{ candidate: CandidateV3; confidence: number } | null> {
  if (demoMode() || !crustdataConfigured()) return null;
  const r = await identifyRaw(input);
  if (!r.ok || !r.data.company) return null;
  const cand = toCandidate(r.data.company, policy.deliveryCity);
  cand.reasons = [input.domain ? "Crustdata Identify match on domain" : "Crustdata Identify match on name", ...cand.reasons.slice(1)];
  return { candidate: cand, confidence: r.data.confidence };
}
