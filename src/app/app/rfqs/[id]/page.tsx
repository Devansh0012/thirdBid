"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { useBreadcrumbTitle, useSession } from "@/components/app-shell";
import { Button, Card, Countdown, EligibilityBadge, ErrorBanner, Field, FindingsList, StateBadge, Stat, cx, inputCls } from "@/components/ui";
import { api, handleAuthError } from "@/lib/api-client";
import { CandidateCard, DataStatusBadge, AiBadge, InsightsCard, RfqDocumentCard } from "@/components/ai";
import type { Approval, BidVersion, BuyerRfqViewV2 as BuyerRfqView, Candidate, CandidatesResponseV3 as CandidatesResponse, RfqInsights, Invitation, Policy, PurchaseOrderV2, SupplierInput, SupplierResult } from "@/lib/contract";
import { formatDate, formatINR, formatIST, formatLakh } from "@/lib/format";

/** One-time supplier links, kept for this tab only and only for the user and organisation that created them. */
const invKey = (id: string, userId: string, orgId: string) => `quotient:links:${userId}:${orgId}:${id}`;

function PolicySummary({ p }: { p: Policy }) {
  const rows: [string, string][] = [
    ["Item", `${p.quantity} × ${p.itemDescription}`],
    ["Deliver to", `${p.deliveryCity} by ${formatDate(p.deliverByDate)}`],
    ["Budget cap", `${formatINR(p.maxTotalPaise)} all-inclusive`],
    ["Max advance", `${p.maxAdvancePercent}%`],
    ["Declarations", [p.requireWarranty && "Manufacturer warranty", p.requireGstInvoice && "GST invoice"].filter(Boolean).join(" · ") || "None"],
    ["Min eligible", `${p.minEligibleSuppliers} suppliers`],
  ];
  return (
    <dl className="grid gap-y-1 text-sm">
      {rows.map(([k, v]) => <div key={k} className="flex justify-between gap-3 border-b border-slate-100 py-1.5"><dt className="text-slate-500">{k}</dt><dd className="text-right font-medium">{v}</dd></div>)}
    </dl>
  );
}

export default function BuyerRfqPage() {
  const { id } = useParams<{ id: string }>();
  const [view, setView] = useState<BuyerRfqView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [invites, setInvites] = useState<Invitation[]>([]);
  const { can, me, active } = useSession();
  const canWrite = can("rfq.write");
  useBreadcrumbTitle(view?.title);

  const load = useCallback(() => api.getRfq(id).then((v) => { setView(v); setError(null); }).catch((e: Error) => { if (!handleAuthError(e)) setError(e.message); }), [id]);
  useEffect(() => {
    load();
    try { setInvites(canWrite ? JSON.parse(sessionStorage.getItem(invKey(id, me.user.id, active.orgId)) ?? "[]") : []); } catch { /* ignore */ }
  }, [id, load, canWrite, me.user.id, active.orgId]);
  useEffect(() => {
    if (!view || view.state === "DRAFT") return;
    const t = setInterval(load, view.state === "OPEN" ? 2000 : 5000); // closed: watch approval / PO / acknowledgement
    return () => clearInterval(t);
  }, [view?.state, load]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <Link href="/app/rfqs" className="mb-3 inline-block text-sm text-slate-500 hover:text-slate-900">← All requests</Link>
      <ErrorBanner error={error} />
      {!view && !error && <p className="text-sm text-slate-500">Loading…</p>}
      {view && (
        <>
          <div className="mb-6 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Request for quotation</p>
              <h1 className="truncate text-2xl font-bold tracking-tight">{view.title}</h1>
              <p className="text-xs text-slate-500">Created by {view.createdBy.email}</p>
            </div>
            <div className="self-start"><StateBadge state={view.state} /></div>
          </div>
          <div className="grid gap-6 lg:grid-cols-3">
            <div className="min-w-0 space-y-6 lg:col-span-2">
              {view.state === "DRAFT" && !canWrite && <Card><p className="text-sm text-slate-600">This request is a draft. A procurement manager will choose suppliers and open bidding.</p></Card>}
              {view.state === "DRAFT" && canWrite && <DraftPanel view={view} onOpened={(inv) => { setInvites(inv); try { sessionStorage.setItem(invKey(id, me.user.id, active.orgId), JSON.stringify(inv)); } catch { /* links stay in memory */ } load(); }} />}
              {view.state === "OPEN" && <OpenPanel view={view} onTick={load} />}
              {(view.state === "CLOSED" || view.state === "ORDERED") && <ResultsPanel view={view} onChange={load} />}
            </div>
            <div className="min-w-0 space-y-6">
              <Card title="Confirmed rules" action={view.state !== "DRAFT" && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">Frozen</span>}>
                <PolicySummary p={view.policy} />
              </Card>
              {invites.length > 0 && view.state === "OPEN" && <InviteLinks invites={invites} suppliers={view.suppliers} />}
              <RfqDocumentCard rfqId={view.id} canGenerate={canWrite} />
            </div>
          </div>
        </>
      )}
    </>
  );
}

function DraftPanel({ view, onOpened }: { view: BuyerRfqView; onOpened: (inv: Invitation[]) => void }) {
  const [cands, setCands] = useState<CandidatesResponse | null>(null);
  const [selected, setSelected] = useState<SupplierInput[]>([]);
  const [manual, setManual] = useState({ name: "", domain: "" });
  const [deadline, setDeadline] = useState(() => defaultDeadline());
  const [demoRound, setDemoRound] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [searching, setSearching] = useState(false);
  const [filter, setFilter] = useState({ q: "", relevance: "all", local: false });
  const runSearch = useCallback((refresh: boolean) => {
    setSearching(true);
    api.candidates(view.id, refresh).then((c) => {
      setCands(c);
    }).catch((e: Error) => setError(`Discovery unavailable: ${e.message}. Add suppliers manually.`)).finally(() => setSearching(false));
  }, [view.id]);
  useEffect(() => { runSearch(false); }, [runSearch]);

  const norm = (s: SupplierInput) => (s.domain || s.name).toLowerCase().replace(/^www\./, "").trim();
  const isSel = (c: Candidate) => selected.some((s) => norm(s) === norm(c));
  const toggle = (c: Candidate) => setSelected((cur) => isSel(c) ? cur.filter((s) => norm(s) !== norm(c)) : [...cur, { name: c.name, domain: c.domain, crustdataId: c.crustdataId, source: c.source }]);
  const dupKeys = selected.map(norm).filter((k, i, a) => a.indexOf(k) !== i);
  const allFictional = selected.length > 0 && selected.every((s) => s.source === "fictional");
  useEffect(() => { if (!allFictional) setDemoRound(false); }, [allFictional]);
  const closes = istToDate(deadline.date, deadline.time);
  const tooLate = deadline.date > view.policy.deliverByDate;

  const [identifying, setIdentifying] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  async function addManual() {
    if (manual.name.trim().length < 2 && !manual.domain.trim()) return;
    setIdentifying(true); setNote(null);
    let s: SupplierInput = { name: manual.name.trim() || manual.domain.trim(), domain: manual.domain.trim() || undefined, source: "manual" };
    try {
      const { match } = await api.identify(view.id, { domain: manual.domain.trim() || undefined, name: manual.name.trim() || undefined });
      if (match && match.confidence >= 0.8) {
        s = { name: match.candidate.name, domain: match.candidate.domain ?? s.domain, crustdataId: match.candidate.crustdataId, source: "crustdata" };
        setNote(`Matched with Crustdata Identify: ${match.candidate.name}${match.candidate.domain ? ` (${match.candidate.domain})` : ""}.`);
      } else setNote("No confident directory match. Added as entered.");
    } catch { setNote("Directory lookup unavailable. Added as entered."); }
    setSelected((cur) => [...cur, s]);
    setManual({ name: "", domain: "" });
    setIdentifying(false);
  }

  async function open() {
    setBusy(true); setError(null);
    try {
      // Calendar deadlines go to the server as the exact IST instant; the server checks them against its own clock.
      const r = await api.openRfq(view.id, demoRound && allFictional
        ? { suppliers: selected, durationSeconds: 120 }
        : { suppliers: selected, closesAt: `${deadline.date}T${deadline.time}:00+05:30` });
      onOpened(r.invitations);
    } catch (e) { setError((e as Error).message); setBusy(false); }
  }

  return (
    <>
      <Card title="3 · Choose suppliers to invite" action={cands && <span className="flex items-center gap-2"><DataStatusBadge status={cands.status} cacheAgeSeconds={cands.cacheAgeSeconds} />{cands.status !== "NOT_CONFIGURED" && cands.status !== "DEMO" && <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => runSearch(true)} disabled={searching}>{searching ? "Searching…" : cands.status === "UNAVAILABLE" ? "Retry search" : "Search again"}</Button>}</span>}>
        {cands && (
          <div className="mb-3 space-y-1 text-xs text-slate-500">
            <p>{cands.label}</p>
            <p>Search: “{cands.query.searchQuery}”{cands.query.industries.length ? ` · industries: ${cands.query.industries.join(", ")}` : ""} · {cands.query.generatedBy === "model" ? "query written by AI" : "rule-based query"} {cands.ai && <AiBadge ai={cands.ai} />}</p>
            {(cands.status === "LIVE" || cands.status === "CACHED") && <p>Real companies from a directory, found {formatIST(cands.fetchedAt)}. A listing does not prove stock, authorisation or reliability. Quotient never contacts them; you send each private link yourself.</p>}
            {cands.status === "DEMO" && <p className="font-medium text-amber-900">Rehearsal mode: these suppliers are fictional. Never use them for a real purchase.</p>}
            {(cands.status === "UNAVAILABLE" || cands.status === "EMPTY" || cands.status === "NOT_CONFIGURED") && <p className="text-slate-800">Add the suppliers you want to invite below.{cands.retryable ? " You can also retry the search." : ""}</p>}
          </div>
        )}
        {(!cands || searching) && !error && <p className="text-sm text-slate-500">{cands ? "Refreshing…" : "Finding candidates…"}</p>}
        {cands && cands.candidates.length > 0 && (
          <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center">
            <input aria-label="Filter suppliers" className={cx(inputCls, "sm:flex-1")} placeholder="Filter by name, capability, location…" value={filter.q} onChange={(e) => setFilter({ ...filter, q: e.target.value })} />
            {cands.candidates.some((c) => c.relevance) && (
              <select aria-label="Relevance filter" className={cx(inputCls, "sm:w-40")} value={filter.relevance} onChange={(e) => setFilter({ ...filter, relevance: e.target.value })}>
                <option value="all">All relevance</option><option value="high">High only</option><option value="medium">Medium and above</option>
              </select>
            )}
            <label className="flex items-center gap-2 whitespace-nowrap text-sm text-slate-600"><input type="checkbox" className="h-4 w-4 accent-slate-900" checked={filter.local} onChange={(e) => setFilter({ ...filter, local: e.target.checked })} />Near {view.policy.deliveryCity}</label>
          </div>
        )}
        {(() => {
          const rank = { high: 0, medium: 1, low: 2 } as const;
          const shown = (cands?.candidates ?? []).filter((c) => {
            const hay = [c.name, c.description, c.industry, c.location, ...(c.specialities ?? [])].join(" ").toLowerCase();
            if (filter.q && !hay.includes(filter.q.toLowerCase())) return false;
            if (filter.relevance === "high" && c.relevance !== "high") return false;
            if (filter.relevance === "medium" && rank[c.relevance ?? "low"] > 1) return false;
            if (filter.local && !c.reasons.some((x) => x.startsWith("Located in"))) return false;
            return true;
          });
          return (
            <>
              {cands && cands.candidates.length > 0 && <p className="mb-2 text-xs text-slate-500">Showing {shown.length} of {cands.candidates.length} · {selected.length} shortlisted</p>}
              {cands && shown.length === 0 && cands.candidates.length > 0 && <p className="rounded-lg border border-dashed border-slate-200 p-4 text-center text-sm text-slate-500">No suppliers match these filters.</p>}
              <ul className="space-y-2">
                {shown.map((c) => <li key={norm(c)}><CandidateCard c={c} rfqId={view.id} selected={isSel(c)} onToggle={() => toggle(c)} /></li>)}
              </ul>
            </>
          );
        })()}
        <div className="mt-4 grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
          <input className={inputCls} placeholder="Add a supplier you know" value={manual.name} onChange={(e) => setManual({ ...manual, name: e.target.value })} />
          <input className={inputCls} placeholder="domain (optional)" value={manual.domain} onChange={(e) => setManual({ ...manual, domain: e.target.value })} />
          <Button variant="secondary" onClick={addManual} disabled={identifying}>{identifying ? "Checking…" : "Add"}</Button>
        </div>
        {note && <p className="mt-2 text-xs text-slate-500">{note}</p>}
        {selected.filter((s) => !cands?.candidates.some((c) => norm(c) === norm(s))).length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-2">
            {selected.filter((s) => !cands?.candidates.some((c) => norm(c) === norm(s))).map((s, i) => (
              <li key={i} className="flex items-center gap-2 rounded-full bg-slate-100 px-3 py-1 text-sm">{s.name}
                <button aria-label={`Remove ${s.name}`} className="text-slate-500 hover:text-rose-600" onClick={() => setSelected((cur) => cur.filter((x) => x !== s))}>×</button>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card title="4 · Open sealed bidding">
        <div className="grid gap-4 sm:grid-cols-2">
          {demoRound && allFictional ? (
            <div><p className="mb-1.5 text-sm font-medium text-slate-700">Bids close</p><p className="text-sm text-slate-800">2 minutes after you open bidding (rehearsal).</p></div>
          ) : <fieldset>
            <legend className="mb-1.5 block text-sm font-medium text-slate-700">Bids close (India Standard Time)</legend>
            <div className="flex gap-2">
              <input type="date" aria-label="Closing date" className={inputCls} value={deadline.date} min={istToday()} max={view.policy.deliverByDate} onChange={(e) => setDeadline({ ...deadline, date: e.target.value })} />
              <input type="time" aria-label="Closing time" className={cx(inputCls, "w-32")} value={deadline.time} onChange={(e) => setDeadline({ ...deadline, time: e.target.value })} />
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
              {[1, 3, 6].map((d) => <button key={d} type="button" className="rounded-full border border-slate-300 px-2.5 py-1 hover:bg-slate-100" onClick={() => setDeadline(defaultDeadline(d))}>In {d} day{d > 1 ? "s" : ""}, 6:00 pm</button>)}
            </div>
            <p className="mt-1.5 text-xs text-slate-600">Every supplier gets the same deadline, enforced by the server clock{Number.isFinite(closes.getTime()) ? `: ${formatIST(closes.toISOString())}` : ""}.</p>
            {tooLate && <p className="mt-1 text-xs font-medium text-rose-700">Bidding must close before the delivery date ({view.policy.deliverByDate}).</p>}
          </fieldset>}
          <Stat label="Suppliers selected" value={selected.length} sub={selected.length < view.policy.minEligibleSuppliers ? `Select at least ${view.policy.minEligibleSuppliers}: approval needs ${view.policy.minEligibleSuppliers} eligible quotes` : `Approval needs ${view.policy.minEligibleSuppliers} eligible quotes`} />
        </div>
        {allFictional && (
          <label className="mt-4 flex items-start gap-2 rounded-md bg-slate-100 p-3 text-sm">
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-slate-900" checked={demoRound} onChange={(e) => setDemoRound(e.target.checked)} />
            <span>Rehearsal: close bidding in 2 minutes. Available only when every selected supplier is a fictional demo supplier.</span>
          </label>
        )}
        {dupKeys.length > 0 && <p className="mt-3 text-sm text-amber-800">Possible duplicate supplier: {dupKeys.join(", ")}. Remove one before opening.</p>}
        <div className="mt-4"><ErrorBanner error={error} /></div>
        <Button className="mt-4 w-full sm:w-auto" onClick={open} disabled={busy || selected.length === 0 || dupKeys.length > 0 || (tooLate && !(demoRound && allFictional))}>Freeze rules and create {selected.length || ""} private link{selected.length === 1 ? "" : "s"}</Button>
        <p className="mt-2 text-xs text-slate-600">Quotient does not send anything. You share each private link with its supplier yourself.</p>
      </Card>
    </>
  );
}

/** Date and time typed in India Standard Time (UTC+5:30), independent of the browser's zone. */
function istToDate(date: string, time: string): Date {
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = time.split(":").map(Number);
  return new Date(Date.UTC(y!, (m ?? 1) - 1, d, hh, mm) - 330 * 60_000);
}
function istToday(offsetDays = 0): string {
  return new Date(Date.now() + 330 * 60_000 + offsetDays * 86_400_000).toISOString().slice(0, 10);
}
function defaultDeadline(days = 3) { return { date: istToday(days), time: "18:00" }; }

function QrCode({ text, label }: { text: string; label: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => { import("qrcode").then((q) => q.toDataURL(text, { margin: 1, width: 220, errorCorrectionLevel: "M" })).then(setSrc).catch(() => setSrc(null)); }, [text]);
  return src ? <img src={src} alt={`QR code for ${label}`} width={160} height={160} className="mx-auto rounded-md border border-slate-200" /> : <div className="mx-auto h-40 w-40 animate-pulse rounded-md bg-slate-100" />;
}

function InviteLinks({ invites, suppliers }: { invites: Invitation[]; suppliers: BuyerRfqView["suppliers"] }) {
  const [copied, setCopied] = useState<string | null>(null);
  const [shown, setShown] = useState<string | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const full = (u: string) => (typeof window !== "undefined" ? window.location.origin : "") + u;
  async function copy(i: Invitation) {
    try { await navigator.clipboard.writeText(full(i.url)); setCopied(i.supplierId); setTimeout(() => setCopied(null), 1500); }
    catch { setShown(i.supplierId); } // clipboard blocked (e.g. plain HTTP on LAN): show the link for manual copy
  }
  return (
    <Card title="Private invitations">
      <p className="mb-3 text-xs text-slate-500">Each link works once, for one supplier, and is shown only in this browser session. Keep this panel off the projector.</p>
      <ul className="space-y-2">
        {invites.map((i) => {
          const opened = suppliers.find((s) => s.supplierId === i.supplierId)?.linkOpened;
          return (
            <li key={i.supplierId} className="rounded-lg border border-slate-200 p-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0"><p className="truncate text-sm font-medium">{i.name}</p><p className="text-[11px] text-slate-500">{opened ? "Link opened" : "Not opened yet"}</p></div>
                <div className="flex shrink-0 gap-1">
                  <Button variant="ghost" className="h-7 px-2 text-xs" onClick={() => setQr(qr === i.supplierId ? null : i.supplierId)}>QR</Button>
                  <Button variant="ghost" className="h-7 px-2 text-xs" onClick={() => setShown(shown === i.supplierId ? null : i.supplierId)}>{shown === i.supplierId ? "Hide" : "Show"}</Button>
                  <Button variant="secondary" className="h-7 px-2.5 text-xs" onClick={() => copy(i)}>{copied === i.supplierId ? "Copied" : "Copy"}</Button>
                </div>
              </div>
              {qr === i.supplierId && <div className="mt-2"><QrCode text={full(i.url)} label={i.name} /><p className="mt-1 text-center text-[11px] text-slate-500">Scan on the supplier’s phone</p></div>}
              {shown === i.supplierId && <input readOnly aria-label={`Invitation link for ${i.name}`} onFocus={(e) => e.currentTarget.select()} className={cx(inputCls, "mt-2 font-mono text-xs")} value={full(i.url)} />}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

function OpenPanel({ view }: { view: BuyerRfqView; onTick: () => void }) {
  const pct = view.invitedCount ? Math.round((view.respondedCount / view.invitedCount) * 100) : 0;
  const opened = view.suppliers.filter((x) => x.linkOpened).length;
  return (
    <>
      <Card>
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="flex items-center gap-2 text-xs font-medium text-emerald-700"><span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />Sealed bidding live</p>
            <Countdown closesAt={view.closesAt!} serverNow={view.serverNow} size="lg" />
            <p className="text-xs text-slate-500">Closes {formatIST(view.closesAt, true)}, enforced by the server clock</p>
          </div>
          <div className="w-full sm:w-64">
            <div className="flex items-baseline justify-between"><p className="text-sm font-medium">Participation</p><p className="tabular text-sm text-slate-600">{view.respondedCount}/{view.invitedCount} quoted</p></div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-slate-900 transition-all" style={{ width: `${pct}%` }} /></div>
            <p className="mt-1.5 text-xs text-slate-500">{opened} of {view.invitedCount} links opened</p>
          </div>
        </div>
      </Card>
      <Card title="Invited suppliers">
        <ul className="divide-y divide-slate-100 text-sm">
          {view.suppliers.map((x) => (
            <li key={x.supplierId} className="flex items-center justify-between gap-3 py-2.5">
              <span className="min-w-0 truncate">{x.name}</span>
              <span className="flex shrink-0 items-center gap-2">
                <span className={cx("rounded-md px-1.5 py-0.5 text-[11px] font-medium", x.linkOpened ? "bg-sky-50 text-sky-700" : "bg-slate-100 text-slate-500")}>{x.linkOpened ? "Link opened" : "Invited"}</span>
                <span className="rounded-md bg-slate-900 px-1.5 py-0.5 text-[11px] font-medium text-white">🔒 sealed</span>
              </span>
            </li>
          ))}
        </ul>
        <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">
          <p className="font-medium">Prices, findings and who has submitted stay hidden until close.</p>
          <p className="mt-0.5 text-slate-600">Only the total count of quotes is shown. Each supplier sees only its own quote and any rule it fails, and can revise before the deadline under the same rules.</p>
        </div>
      </Card>
    </>
  );
}

function VersionRow({ v, latest }: { v: BidVersion; latest: boolean }) {
  return (
    <div className={cx("rounded-xl border p-3", latest ? "border-slate-300 bg-white" : "border-dashed border-slate-200 bg-slate-50 opacity-80")}>
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="font-semibold">Revision {v.revision} {latest ? <span className="ml-1 rounded bg-slate-900 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-white">counts</span> : <span className="ml-1 text-xs font-normal text-slate-500">superseded</span>}</span>
        <EligibilityBadge e={v.eligibility} />
      </div>
      <p className="mt-1 text-xs text-slate-500">Submitted {formatIST(v.submittedAt, true)}</p>
      <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-4">
        <div><dt className="text-xs text-slate-500">Unit price</dt><dd className="font-medium">{formatINR(v.fields.unitPricePaise)}</dd></div>
        <div><dt className="text-xs text-slate-500">Total</dt><dd className="font-medium">{formatLakh(v.totalPaise)}</dd></div>
        <div><dt className="text-xs text-slate-500">Advance</dt><dd className="font-medium">{v.fields.advancePercent}% · {formatLakh(v.advancePaise)}</dd></div>
        <div><dt className="text-xs text-slate-500">Arrival</dt><dd className="font-medium">{formatDate(v.fields.arrivalDate)}</dd></div>
      </dl>
      <div className="mt-3"><FindingsList findings={v.findings} compact /></div>
    </div>
  );
}

function ApprovalCard({ a }: { a: Approval }) {
  const tone = a.status === "PENDING" ? "border-amber-300 bg-amber-50" : a.status === "APPROVED" ? "border-emerald-300 bg-emerald-50" : a.status === "CLARIFICATION_REQUESTED" ? "border-sky-300 bg-sky-50" : "border-rose-300 bg-rose-50";
  return (
    <Card className={tone}>
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">Finance approval · {a.status}</p>
      <p className="mt-1 font-semibold">{a.supplierName} · revision {a.revision} · {formatINR(a.totalPaise)}</p>
      <p className="mt-1 text-sm text-slate-700">Recommended by {a.requestedBy.email} · {formatIST(a.requestedAt)}{a.note ? ` · “${a.note}”` : ""}</p>
      {a.status === "PENDING" && <p className="mt-2 text-sm text-amber-900">Waiting for a finance approver. The person who recommended cannot approve.</p>}
      {a.status === "CLARIFICATION_REQUESTED" && <p className="mt-2 text-sm font-medium text-sky-900">Finance asked a question. Answer it in your note and request approval again.</p>}
      {a.decidedBy && <p className="mt-2 text-sm text-slate-700">{a.status === "APPROVED" ? "Approved" : a.status === "REJECTED" ? "Rejected" : "Question"} by {a.decidedBy.email} · {formatIST(a.decidedAt)}{a.comment ? ` · “${a.comment}”` : ""}</p>}
      {a.status === "PENDING" && <Link href={`/app/approvals/${a.id}`} className="mt-3 inline-block text-sm font-semibold text-indigo-700 hover:underline">Open approval →</Link>}
    </Card>
  );
}

function ResultsPanel({ view, onChange }: { view: BuyerRfqView; onChange: () => void }) {
  const { can } = useSession();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);
  const order = view.order;
  const approval = view.approval;

  const results: SupplierResult[] = [...(view.results ?? [])].sort((a, b) => (a.latest?.totalPaise ?? Infinity) - (b.latest?.totalPaise ?? Infinity));
  const d = view.decision;
  const winner = d?.status === "RECOMMENDED" ? results.find((r) => r.latest?.id === d.bidVersionId) : undefined;
  const canRecommend = can("rfq.recommend") && d?.status === "RECOMMENDED" && !order && (!approval || approval.status === "REJECTED" || approval.status === "CLARIFICATION_REQUESTED");
  const [insights, setInsights] = useState<RfqInsights | null>(null);
  const factsKey = JSON.stringify(results.map((x) => x.latest?.id)) + d?.status;
  useEffect(() => { api.insights(view.id).then(setInsights).catch(() => setInsights(null)); }, [view.id, factsKey]); // eslint-disable-line react-hooks/exhaustive-deps

  async function recommend() {
    if (d?.status !== "RECOMMENDED") return;
    setBusy(true); setError(null);
    try { await api.recommend(view.id, d.bidVersionId, note.trim() || undefined); onChange(); } catch (e) { if (!handleAuthError(e)) setError((e as Error).message); } finally { setBusy(false); }
  }

  return (
    <>
      {d && (
        <Card className={cx(d.status === "HOLD" ? "border-amber-300" : "border-emerald-300")}>
          {d.status === "HOLD" ? (
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-amber-800">On hold · no order can be approved</p>
              <p className="mt-1 text-lg font-semibold">{d.message}</p>
              <p className="mt-1 text-sm text-slate-700">{d.reasons.includes("TIE_FOR_LOWEST") ? "Two eligible quotes have the same lowest total. Quotient never breaks a tie automatically." : `${d.eligibleCount} eligible of ${view.policy.minEligibleSuppliers} required. Quotient never lowers this threshold automatically.`} This request stays on record as it is.</p>
              <p className="mt-2 text-sm text-slate-700"><b>Next step:</b> {d.reasons.includes("TIE_FOR_LOWEST") ? "decide outside Quotient with your approver, or run a new request with the tied suppliers." : "start a new request and invite more suppliers."}</p>
              {can("rfq.write") && <Link href="/app/rfqs/new" className="mt-3 inline-flex h-9 items-center rounded-md border border-slate-300 bg-white px-3 text-sm font-semibold hover:bg-slate-100">Start a new request</Link>}
            </div>
          ) : (
            <div className="space-y-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">Lowest eligible total · computed from the confirmed rules</p>
                <p className="mt-1 text-lg font-semibold">{winner?.name}</p>
                <p className="text-sm text-slate-600">{formatINR(d.totalPaise)} · revision {winner?.latest?.revision} · {winner?.latest?.fields.advancePercent}% advance ({formatLakh(winner?.latest?.advancePaise ?? 0)} upfront) · {d.eligibleCount} eligible</p>
              </div>
              {canRecommend && (
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input className={cx(inputCls, "sm:flex-1")} placeholder="Note for finance (optional)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
                  <Button onClick={recommend} disabled={busy}>{busy ? "Sending…" : "Request finance approval"}</Button>
                </div>
              )}
              {!can("rfq.recommend") && !approval && <p className="text-sm text-slate-500">Waiting for a procurement manager to recommend this supplier.</p>}
            </div>
          )}
          <div className="mt-3"><ErrorBanner error={error} /></div>
        </Card>
      )}
      {insights ? <InsightsCard insights={insights} /> : <Card><div className="h-16 animate-pulse rounded-xl bg-slate-100" aria-label="Loading round summary" /></Card>}
      {approval && <ApprovalCard a={approval} />}
      {order && <OrderCard order={order} />}
      <Card title="Side-by-side comparison" action={<span className="text-xs text-slate-500">Latest revision per supplier · sorted by delivered total</span>}>
        <div className="-mx-5 overflow-x-auto px-5 sm:-mx-6 sm:px-6">
          <table className="w-full min-w-[640px] border-separate border-spacing-0 text-sm">
            <thead>
              <tr>
                <th className="sticky left-0 z-10 w-40 bg-white py-2 pr-3 text-left text-xs font-medium text-slate-500" />
                {results.map((x) => {
                  const win = winner?.supplierId === x.supplierId;
                  return (
                    <th key={x.supplierId} className={cx("min-w-[150px] rounded-t-lg px-3 py-2.5 text-left align-top", win && "bg-emerald-50")}>
                      {win && <span className="mb-1 inline-flex rounded-md bg-emerald-600 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white">Recommended</span>}
                      <button className="block text-left text-[13px] font-semibold text-slate-900 hover:underline" onClick={() => setExpanded(expanded === x.supplierId ? null : x.supplierId)}>{x.name}</button>
                      <span className="mt-1 block">{x.latest ? <EligibilityBadge e={x.latest.eligibility} /> : <span className="text-xs font-normal text-slate-400">No quote</span>}</span>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="tabular">
              {([
                ["Unit price (all-in)", (v: BidVersion) => formatINR(v.fields.unitPricePaise)],
                ["Quantity", () => String(view.policy.quantity)],
                ["Delivered total", (v: BidVersion) => <b>{formatINR(v.totalPaise)}</b>],
                ["vs budget cap", (v: BidVersion) => { const d = view.policy.maxTotalPaise - v.totalPaise; return <span className={d < 0 ? "text-rose-700" : "text-slate-600"}>{d < 0 ? `${formatINR(-d)} over` : `${formatINR(d)} under`}</span>; }],
                ["Advance", (v: BidVersion) => `${v.fields.advancePercent}% · ${formatINR(v.advancePaise)}`],
                ["Balance on delivery", (v: BidVersion) => formatINR(v.totalPaise - v.advancePaise)],
                ["Arrival", (v: BidVersion) => formatDate(v.fields.arrivalDate)],
                ["Revisions", (v: BidVersion) => String(v.revision)],
              ] as [string, (v: BidVersion) => React.ReactNode][]).map(([label, cell]) => (
                <tr key={label}>
                  <td className="sticky left-0 z-10 border-t border-slate-100 bg-white py-2 pr-3 text-xs text-slate-500">{label}</td>
                  {results.map((x) => <td key={x.supplierId} className={cx("border-t border-slate-100 px-3 py-2", winner?.supplierId === x.supplierId && "bg-emerald-50")}>{x.latest ? cell(x.latest) : <span className="text-slate-300">—</span>}</td>)}
                </tr>
              ))}
              {(["SPEC", "TOTAL", "DELIVERY", "ADVANCE", "WARRANTY", "INVOICE"] as const).map((rule) => (
                <tr key={rule}>
                  <td className="sticky left-0 z-10 border-t border-slate-100 bg-white py-1.5 pr-3 text-xs text-slate-500">{({ SPEC: "Spec & quantity", TOTAL: "Within budget", DELIVERY: "Delivery date", ADVANCE: "Advance limit", WARRANTY: "Warranty", INVOICE: "GST invoice" })[rule]}</td>
                  {results.map((x) => {
                    const f = x.latest?.findings.find((y) => y.rule === rule);
                    return <td key={x.supplierId} className={cx("border-t border-slate-100 px-3 py-1.5", winner?.supplierId === x.supplierId && "bg-emerald-50")} title={f?.message}>
                      {!f ? <span className="text-slate-300">—</span> : <span className={cx("inline-flex items-center gap-1 text-xs font-medium", f.status === "PASS" ? "text-emerald-700" : f.status === "FAIL" ? "text-rose-700" : "text-amber-700")}>{f.status === "PASS" ? "✓ Pass" : f.status === "FAIL" ? "✕ Fail" : "? Unknown"}</span>}
                    </td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-slate-500">Quotient’s rules engine decides eligibility and the recommendation: the unique lowest delivered total among eligible quotes, with at least {view.policy.minEligibleSuppliers} eligible. Select a supplier name to see every revision.</p>
      </Card>
      {results.filter((r) => r.versions.length > 0 && (expanded === r.supplierId || r.versions.length > 1)).map((r) => (
        <Card key={r.supplierId} title={`${r.name}: revision history`}>
          <div className="space-y-3">{[...r.versions].reverse().map((v) => <VersionRow key={v.id} v={v} latest={v.id === r.latest?.id} />)}</div>
        </Card>
      ))}
    </>
  );
}

function OrderCard({ order }: { order: PurchaseOrderV2 }) {
  return (
    <Card className="border-indigo-300 bg-gradient-to-br from-indigo-50 to-white">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-indigo-700">Sandbox purchase order · not a real order</p>
          <p className="mt-1 font-mono text-2xl font-bold">{order.poNumber}</p>
          <p className="mt-1 text-sm text-slate-600">{order.supplierName} · revision {order.revision} · approved {formatIST(order.approvedAt, true)}</p>
        </div>
        <span className={cx("self-start rounded-full px-3 py-1 text-xs font-semibold", order.status === "ACKNOWLEDGED" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800")}>
          {order.status === "ACKNOWLEDGED" ? `Acknowledged by supplier · ${formatIST(order.acknowledgedAt)}` : "Awaiting supplier acknowledgement"}
        </span>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <Stat label="Order total" value={formatLakh(order.totalPaise)} sub={formatINR(order.totalPaise)} />
        <Stat label="Upfront" value={formatLakh(order.advancePaise)} sub={`${order.advancePercent}% advance`} />
        <Stat label="Remaining balance" value={formatLakh(order.totalPaise - order.advancePaise)} sub="deferred payment, not a discount" />
      </div>
    </Card>
  );
}
