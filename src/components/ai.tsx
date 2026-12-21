"use client";
import { useState } from "react";
import { Button, Card, cx } from "@/components/ui";
import { api } from "@/lib/api-client";
import type { AiMeta, CandidateV3, DataStatus, EnrichResponse, RfqDocument, RfqInsights, SupplierAssist } from "@/lib/contract";
import { formatDate, formatINR, formatIST, formatLakh } from "@/lib/format";

const STATUS: Record<DataStatus, [string, string]> = {
  LIVE: ["Live directory data", "border-emerald-300 bg-emerald-50 text-emerald-900"],
  CACHED: ["Saved directory data", "border-slate-300 bg-white text-slate-800"],
  DEMO: ["Fictional demo data", "border-amber-300 bg-amber-50 text-amber-900"],
  UNAVAILABLE: ["Search unavailable", "border-rose-300 bg-rose-50 text-rose-800"],
  EMPTY: ["No matches", "border-slate-300 bg-white text-slate-800"],
  NOT_CONFIGURED: ["Search not set up", "border-slate-300 bg-white text-slate-800"],
};
export function DataStatusBadge({ status, cacheAgeSeconds }: { status: DataStatus; cacheAgeSeconds?: number }) {
  const [label, style] = STATUS[status];
  const age = status === "CACHED" && cacheAgeSeconds !== undefined ? ` · ${cacheAgeSeconds < 3600 ? `${Math.max(1, Math.round(cacheAgeSeconds / 60))} min` : `${Math.round(cacheAgeSeconds / 3600)} h`} old` : "";
  return <span className={cx("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold", style)}>{label}{age}</span>;
}

export function AiBadge({ ai, fallback = "Standard text" }: { ai: AiMeta | undefined; fallback?: string }) {
  return ai
    ? <span title={`Generated ${formatIST(ai.generatedAt)}`} className="inline-flex items-center gap-1 rounded-full bg-violet-100 px-2 py-0.5 text-[11px] font-semibold text-violet-800">✦ AI · {ai.model}</span>
    : <span className="inline-flex rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">{fallback}</span>;
}

const REL = { high: "bg-emerald-50 text-emerald-700 ring-emerald-200", medium: "bg-sky-50 text-sky-700 ring-sky-200", low: "bg-slate-50 text-slate-600 ring-slate-200" } as const;

export function CandidateCard({ c, rfqId, selected, onToggle }: { c: CandidateV3; rfqId: string; selected: boolean; onToggle: () => void }) {
  const [details, setDetails] = useState<EnrichResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const live = c.source === "crustdata";
  async function loadDetails() {
    setOpen(true);
    if (details || !c.crustdataId) return;
    setLoading(true);
    try { setDetails(await api.enrich(rfqId, c.crustdataId)); } catch (e) { setDetails({ status: "UNAVAILABLE", fetchedAt: new Date().toISOString(), company: null, contacts: [], contactNote: (e as Error).message }); } finally { setLoading(false); }
  }
  const co = details?.company;
  const email = co?.companyEmail ?? c.companyEmail, phone = co?.companyPhone ?? c.companyPhone;
  return (
    <div className={cx("rounded-xl border p-3 transition", selected ? "border-indigo-300 bg-indigo-50/60" : "border-slate-200 bg-white")}>
      <div className="flex items-start gap-3">
        <input type="checkbox" aria-label={`Select ${c.name}`} className="mt-1 h-4 w-4 shrink-0 accent-indigo-600" checked={selected} onChange={onToggle} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-semibold">{c.name}</p>
            {c.relevance && <span className={cx("rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1", REL[c.relevance])}>{c.relevance} relevance</span>}
          </div>
          <p className="mt-0.5 text-xs text-slate-500">
            {[c.location, c.industry, c.employeeRange && `${c.employeeRange} employees`].filter(Boolean).join(" · ") || c.reasons.join(" · ")}
          </p>
          {(c.website || c.domain) && <a href={c.website ?? `https://${c.domain}`} target="_blank" rel="noopener noreferrer nofollow" className="text-xs font-medium text-indigo-600 hover:underline">{c.domain ?? c.website}</a>}
          {c.description && <p className="mt-1.5 line-clamp-2 text-sm text-slate-700">{c.description}</p>}
          {!!c.specialities?.length && <p className="mt-1 text-xs text-slate-500">Specialities: {c.specialities.slice(0, 6).join(", ")}</p>}
          {!!c.evidence?.length && (
            <ul className="mt-2 space-y-1">
              {c.evidence.map((e, i) => <li key={i} className="text-xs text-slate-700"><span className="font-medium">✓ {e.claim}</span> <span className="text-slate-500">· {e.field}: “{e.quote}”</span></li>)}
            </ul>
          )}
          {live && c.crustdataId && (
            <div className="mt-2">
              {!open ? <button className="text-xs font-semibold text-indigo-600 hover:underline" onClick={loadDetails}>View company details &amp; contacts</button> : (
                <div className="mt-1 rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs">
                  {loading && <p className="text-slate-500">Loading from Crustdata…</p>}
                  {details && (
                    <>
                      <div className="mb-1 flex items-center gap-2"><DataStatusBadge status={details.status} /><span className="text-slate-500">Company Enrich · {formatIST(details.fetchedAt)}</span></div>
                      {co?.employeeRange && <p>Employees: {co.employeeRange}</p>}
                      <p>Company email: {email ?? <span className="text-slate-400">not available</span>} · Phone: {phone ?? <span className="text-slate-400">not available</span>}</p>
                      {co?.linkedinUrl && <a className="text-indigo-600 hover:underline" href={co.linkedinUrl} target="_blank" rel="noopener noreferrer nofollow">Company profile</a>}
                      <p className="mt-2 font-semibold">People in commercial roles</p>
                      {details.contacts.length === 0 && <p className="text-slate-500">None found.</p>}
                      <ul className="mt-1 space-y-1">{details.contacts.map((p, i) => (
                        <li key={i}>{p.name}{p.title && <span className="text-slate-500"> · {p.title}</span>}{p.location && <span className="text-slate-400"> · {p.location}</span>}{p.profileUrl && <> · <a className="text-indigo-600 hover:underline" href={p.profileUrl} target="_blank" rel="noopener noreferrer nofollow">profile</a></>}</li>
                      ))}</ul>
                      <p className="mt-2 text-[11px] text-slate-500">{details.contactNote}</p>
                    </>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function RfqDocumentView({ doc }: { doc: RfqDocument }) {
  const List = ({ items }: { items: string[] }) => <ul className="list-inside list-disc space-y-1 text-sm text-slate-700">{items.map((x, i) => <li key={i}>{x}</li>)}</ul>;
  const Table = ({ rows }: { rows: { name: string; value: string }[] }) => (
    <table className="w-full text-sm"><tbody className="divide-y divide-slate-100">{rows.map((r, i) => <tr key={i}><td className="w-2/5 py-1.5 pr-3 text-slate-500">{r.name}</td><td className="py-1.5 font-medium">{r.value}</td></tr>)}</tbody></table>
  );
  return (
    <article className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-lg font-bold">{doc.title}</h3><AiBadge ai={doc.ai} fallback="Template" /></div>
      <p className="text-sm text-slate-700">{doc.introduction}</p>
      <section><h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Scope of supply</h4><List items={doc.scopeOfSupply} /></section>
      <section><h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Technical requirements</h4><Table rows={doc.technicalRequirements} /></section>
      <section><h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Commercial terms (from confirmed rules)</h4><Table rows={doc.commercialTerms} /></section>
      <section><h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Evaluation</h4><List items={doc.evaluationMethod} /></section>
      <section><h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">How to submit</h4><List items={doc.submissionInstructions} /></section>
      {!!doc.notes.length && <section><h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Notes</h4><List items={doc.notes} /></section>}
    </article>
  );
}

export function RfqDocumentCard({ rfqId, canGenerate }: { rfqId: string; canGenerate: boolean }) {
  const [doc, setDoc] = useState<RfqDocument | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [show, setShow] = useState(false);
  async function load(generate: boolean) {
    setBusy(true); setErr(null);
    try { const r = generate ? await api.generateRfqDocument(rfqId) : await api.rfqDocument(rfqId); setDoc(r.document); if (r.document) setShow(true); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <Card title="RFQ document" action={doc && <button className="text-xs font-semibold text-indigo-600 hover:underline" onClick={() => setShow(!show)}>{show ? "Hide" : "Show"}</button>}>
      {doc === undefined && <div className="flex flex-wrap gap-2"><Button variant="secondary" onClick={() => load(false)} disabled={busy}>Load saved</Button>{canGenerate && <Button onClick={() => load(true)} disabled={busy}>{busy ? "Writing…" : "✦ Generate professional RFQ"}</Button>}</div>}
      {doc === null && canGenerate && <Button onClick={() => load(true)} disabled={busy}>{busy ? "Writing…" : "✦ Generate professional RFQ"}</Button>}
      {doc === null && !canGenerate && <p className="text-sm text-slate-500">No RFQ document yet.</p>}
      {err && <p className="mt-2 text-sm text-rose-700">{err}</p>}
      {doc && show && <div className="mt-2"><RfqDocumentView doc={doc} /></div>}
      <p className="mt-3 text-xs text-slate-500">AI writes the wording. Quantities, amounts, dates and rules are inserted from the confirmed policy, and any AI text containing a figure not in the policy is replaced by the template.</p>
    </Card>
  );
}

export function InsightsCard({ insights }: { insights: RfqInsights }) {
  return (
    <Card title={<span className="flex items-center gap-2">Round summary <AiBadge ai={insights.ai} fallback="System summary" /></span>}>
      <p className="text-sm text-slate-700">{insights.comparisonSummary}</p>
      <p className="mt-3 rounded-xl bg-slate-50 p-3 text-sm"><span className="font-semibold">Decision: </span>{insights.decisionSummary}</p>
      {!!insights.pointsToReview.length && <><p className="mt-3 text-xs font-semibold uppercase tracking-wide text-slate-500">Points to review</p><ul className="mt-1 list-inside list-disc text-sm text-slate-700">{insights.pointsToReview.map((x, i) => <li key={i}>{x}</li>)}</ul></>}
      <p className="mt-3 text-xs text-slate-500">Eligibility, totals and the recommendation are computed by Quotient’s rules engine; the summary only explains them. Figures not present in the computed results are rejected.</p>
    </Card>
  );
}

export function AssistCard({ assist, closed, onApply }: { assist: SupplierAssist; closed: boolean; onApply: (co: NonNullable<SupplierAssist["counteroffer"]>) => void }) {
  if (!assist.explanations.length) return null;
  const co = assist.counteroffer;
  const show = (field: string, v: unknown) => field === "unitPricePaise" && typeof v === "number" ? `${formatINR(v)} / unit` : field === "arrivalDate" && typeof v === "string" ? formatDate(v) : field === "advancePercent" ? `${v}%` : typeof v === "boolean" ? (v ? "Yes" : "No") : v == null ? "not declared" : String(v);
  const label: Record<string, string> = { unitPricePaise: "Unit price", arrivalDate: "Arrival date", advancePercent: "Advance", matchesSpecAndQuantity: "Exact spec & quantity", manufacturerWarranty: "Manufacturer warranty", gstInvoice: "GST invoice" };
  return (
    <Card className="border-violet-200" title={<span className="flex items-center gap-2">How to become eligible <AiBadge ai={assist.ai} fallback="Rule messages" /></span>}>
      <p className="text-sm text-slate-700">{assist.overall}</p>
      <ul className="mt-3 space-y-2">{assist.explanations.map((e) => <li key={e.rule} className="rounded-lg bg-violet-50 px-3 py-2 text-sm"><span className="font-semibold">{e.rule}</span> · {e.explanation}</li>)}</ul>
      {co && (
        <div className="mt-4 rounded-xl border border-slate-200 p-3">
          <p className="text-sm font-semibold">Suggested compliant revision</p>
          <table className="mt-2 w-full text-sm"><tbody className="divide-y divide-slate-100">{co.changes.map((c) => (
            <tr key={c.field}><td className="py-1.5 pr-2 text-slate-500">{label[c.field] ?? c.field}</td><td className="py-1.5 pr-2 text-slate-400 line-through">{show(c.field, c.from)}</td><td className="py-1.5 font-semibold">{show(c.field, c.to)}</td></tr>
          ))}</tbody></table>
          {co.resultingTotalPaise != null && <p className="mt-2 text-xs text-slate-600">Resulting total {formatLakh(co.resultingTotalPaise)}{co.resultingAdvancePaise != null && ` · upfront ${formatLakh(co.resultingAdvancePaise)}`}</p>}
          <p className="mt-1 text-xs text-slate-500">Change only what you can genuinely offer. Nothing is submitted until you review and submit.</p>
          {!closed && <Button className="mt-3" onClick={() => onApply(co)}>Use these values in my revision</Button>}
        </div>
      )}
    </Card>
  );
}
