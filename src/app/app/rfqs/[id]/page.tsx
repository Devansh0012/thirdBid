"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { useSession } from "@/components/app-shell";
import { Button, Card, Countdown, EligibilityBadge, ErrorBanner, Field, FindingsList, StateBadge, Stat, cx, inputCls } from "@/components/ui";
import { api, handleAuthError } from "@/lib/api-client";
import { CandidateCard, DataStatusBadge, AiBadge, InsightsCard, RfqDocumentCard } from "@/components/ai";
import type { Approval, BidVersion, BuyerRfqViewV2 as BuyerRfqView, Candidate, CandidatesResponseV3 as CandidatesResponse, RfqInsights, Invitation, Policy, PurchaseOrderV2, SupplierInput, SupplierResult } from "@/lib/contract";
import { formatDate, formatINR, formatIST, formatLakh } from "@/lib/format";

const invKey = (id: string) => `thirdbid:invites:${id}`;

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
  const { can } = useSession();
  const canWrite = can("rfq.write");

  const load = useCallback(() => api.getRfq(id).then((v) => { setView(v); setError(null); }).catch((e: Error) => { if (!handleAuthError(e)) setError(e.message); }), [id]);
  useEffect(() => {
    load();
    try { setInvites(JSON.parse(sessionStorage.getItem(invKey(id)) ?? "[]")); } catch { /* ignore */ }
  }, [id, load]);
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
            <StateBadge state={view.state} />
          </div>
          <div className="grid gap-6 lg:grid-cols-3">
            <div className="space-y-6 lg:col-span-2">
              {view.state === "DRAFT" && !canWrite && <Card><p className="text-sm text-slate-600">This request is a draft. A procurement manager will choose suppliers and open bidding.</p></Card>}
              {view.state === "DRAFT" && canWrite && <DraftPanel view={view} onOpened={(inv) => { setInvites(inv); try { sessionStorage.setItem(invKey(id), JSON.stringify(inv)); } catch { /* links stay in memory */ } load(); }} />}
              {view.state === "OPEN" && <OpenPanel view={view} onTick={load} />}
              {(view.state === "CLOSED" || view.state === "ORDERED") && <ResultsPanel view={view} onChange={load} />}
            </div>
            <div className="space-y-6">
              <Card title="Confirmed rules" action={view.state !== "DRAFT" && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">Frozen</span>}>
                <PolicySummary p={view.policy} />
              </Card>
              {invites.length > 0 && view.state === "OPEN" && <InviteLinks invites={invites} />}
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
  const [duration, setDuration] = useState("120");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [searching, setSearching] = useState(false);
  const runSearch = useCallback((refresh: boolean) => {
    setSearching(true);
    api.candidates(view.id, refresh).then((c) => {
      setCands(c);
      if (c.status === "DEMO") setSelected((cur) => cur.length ? cur : c.candidates.slice(0, 3).map(({ name, domain, source }) => ({ name, domain, source })));
    }).catch((e: Error) => setError(`Discovery unavailable: ${e.message}. Add suppliers manually.`)).finally(() => setSearching(false));
  }, [view.id]);
  useEffect(() => { runSearch(false); }, [runSearch]);

  const norm = (s: SupplierInput) => (s.domain || s.name).toLowerCase().replace(/^www\./, "").trim();
  const isSel = (c: Candidate) => selected.some((s) => norm(s) === norm(c));
  const toggle = (c: Candidate) => setSelected((cur) => isSel(c) ? cur.filter((s) => norm(s) !== norm(c)) : [...cur, { name: c.name, domain: c.domain, crustdataId: c.crustdataId, source: c.source }]);
  const dupKeys = selected.map(norm).filter((k, i, a) => a.indexOf(k) !== i);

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
      const r = await api.openRfq(view.id, { suppliers: selected, durationSeconds: Number(duration) });
      onOpened(r.invitations);
    } catch (e) { setError((e as Error).message); setBusy(false); }
  }

  return (
    <>
      <Card title="3 · Choose suppliers to invite" action={cands && <span className="flex items-center gap-2"><DataStatusBadge status={cands.status} /><Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => runSearch(true)} disabled={searching}>{searching ? "Searching…" : "↻ Refresh"}</Button></span>}>
        {cands && (
          <div className="mb-3 space-y-1 text-xs text-slate-500">
            <p>{cands.label}</p>
            <p>Search: “{cands.query.searchQuery}”{cands.query.industries.length ? ` · industries: ${cands.query.industries.join(", ")}` : ""} · {cands.query.generatedBy === "model" ? "query written by AI" : "rule-based query"} {cands.ai && <AiBadge ai={cands.ai} />}</p>
            {cands.errors.length > 0 && <p className="text-amber-700">Provider: {cands.errors.join("; ")}</p>}
            {cands.status !== "DEMO" && <p>Real companies from a directory. ThirdBid never contacts them, and selected suppliers receive only a private link that you send yourself.</p>}
          </div>
        )}
        {(!cands || searching) && !error && <p className="text-sm text-slate-500">{cands ? "Refreshing…" : "Finding candidates…"}</p>}
        <ul className="space-y-2">
          {cands?.candidates.map((c) => <li key={norm(c)}><CandidateCard c={c} rfqId={view.id} selected={isSel(c)} onToggle={() => toggle(c)} /></li>)}
        </ul>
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
          <Field label="Bidding window" hint="Same deadline for every supplier, enforced by the server clock.">
            <select aria-label="Bidding window" className={inputCls} value={duration} onChange={(e) => setDuration(e.target.value)}>
              <option value="45">45 seconds (live demo)</option>
              <option value="90">90 seconds</option>
              <option value="120">2 minutes</option>
              <option value="300">5 minutes</option>
              <option value="3600">1 hour</option>
              <option value="86400">24 hours</option>
            </select>
          </Field>
          <Stat label="Suppliers selected" value={selected.length} sub={`Policy needs ${view.policy.minEligibleSuppliers} eligible`} />
        </div>
        {dupKeys.length > 0 && <p className="mt-3 text-sm text-amber-700">Possible duplicate supplier: {dupKeys.join(", ")}. Remove one before opening.</p>}
        <div className="mt-4"><ErrorBanner error={error} /></div>
        <Button className="mt-4 w-full sm:w-auto" onClick={open} disabled={busy || selected.length === 0 || dupKeys.length > 0}>Freeze rules and create private links</Button>
      </Card>
    </>
  );
}

function InviteLinks({ invites }: { invites: Invitation[] }) {
  const [copied, setCopied] = useState<string | null>(null);
  const [shown, setShown] = useState<string | null>(null);
  const full = (u: string) => (typeof window !== "undefined" ? window.location.origin : "") + u;
  async function copy(i: Invitation) {
    try { await navigator.clipboard.writeText(full(i.url)); setCopied(i.supplierId); setTimeout(() => setCopied(null), 1500); }
    catch { setShown(i.supplierId); } // clipboard blocked (e.g. plain HTTP on LAN): show the link for manual copy
  }
  return (
    <Card title="Private invitation links">
      <p className="mb-3 text-xs text-slate-500">Each link works once and only for that supplier. Do not show these on the projector.</p>
      <ul className="space-y-2">
        {invites.map((i) => (
          <li key={i.supplierId} className="rounded-xl border border-slate-200 p-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="min-w-0 truncate text-sm font-medium">{i.name}</span>
              <div className="flex shrink-0 gap-1">
                <Button variant="ghost" className="px-2 py-1.5 text-xs" onClick={() => setShown(shown === i.supplierId ? null : i.supplierId)}>{shown === i.supplierId ? "Hide" : "Show"}</Button>
                <Button variant="secondary" className="px-3 py-1.5 text-xs" onClick={() => copy(i)}>{copied === i.supplierId ? "Copied" : "Copy link"}</Button>
              </div>
            </div>
            {shown === i.supplierId && <input readOnly aria-label={`Invitation link for ${i.name}`} onFocus={(e) => e.currentTarget.select()} className={cx(inputCls, "mt-2 font-mono text-xs")} value={full(i.url)} />}
          </li>
        ))}
      </ul>
    </Card>
  );
}

function OpenPanel({ view }: { view: BuyerRfqView; onTick: () => void }) {
  return (
    <Card title="Sealed bidding in progress">
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 sm:col-span-1">
          <div className="text-xs font-medium uppercase tracking-wide text-slate-500">Closes in</div>
          <Countdown closesAt={view.closesAt!} serverNow={view.serverNow} size="lg" />
          <div className="mt-0.5 text-xs text-slate-500">{formatIST(view.closesAt, true)}</div>
        </div>
        <Stat label="Responded" value={`${view.respondedCount} / ${view.invitedCount}`} sub="distinct suppliers" />
        <Stat label="Prices visible" value="None" sub="sealed until close" />
      </div>
      <div className="mt-5 rounded-xl border border-indigo-100 bg-indigo-50 p-4 text-sm text-indigo-900">
        <p className="font-semibold">🔒 Prices and findings are hidden from you until bidding closes.</p>
        <p className="mt-1">Only each supplier sees its own quote and any rule it fails. Suppliers can revise before the deadline under the same rules.</p>
      </div>
      <ul className="mt-4 divide-y divide-slate-100 text-sm">
        {view.suppliers.map((s) => <li key={s.supplierId} className="flex justify-between py-2"><span>{s.name}</span><span className="text-slate-400">sealed</span></li>)}
      </ul>
    </Card>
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
  const tone = a.status === "PENDING" ? "border-amber-300 bg-amber-50" : a.status === "APPROVED" ? "border-emerald-300 bg-emerald-50" : "border-rose-300 bg-rose-50";
  return (
    <Card className={tone}>
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">Finance approval · {a.status}</p>
      <p className="mt-1 font-semibold">{a.supplierName} · revision {a.revision} · {formatINR(a.totalPaise)}</p>
      <p className="mt-1 text-sm text-slate-700">Recommended by {a.requestedBy.email} · {formatIST(a.requestedAt)}{a.note ? ` · “${a.note}”` : ""}</p>
      {a.status === "PENDING" && <p className="mt-2 text-sm text-amber-900">Waiting for a finance approver. The person who recommended cannot approve.</p>}
      {a.decidedBy && <p className="mt-2 text-sm text-slate-700">{a.status === "APPROVED" ? "Approved" : "Rejected"} by {a.decidedBy.email} · {formatIST(a.decidedAt)}{a.comment ? ` · “${a.comment}”` : ""}</p>}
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
  const canRecommend = can("rfq.recommend") && d?.status === "RECOMMENDED" && !order && (!approval || approval.status === "REJECTED");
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
              <p className="text-xs font-semibold uppercase tracking-wide text-amber-700">On hold · no order can be issued</p>
              <p className="mt-1 text-lg font-semibold">{d.message}</p>
              <p className="mt-1 text-sm text-slate-600">{d.eligibleCount} eligible of {view.policy.minEligibleSuppliers} required. To get more bids, open a new round. The threshold is never lowered automatically.</p>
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
                  <Button onClick={recommend} disabled={busy}>{busy ? "Sending…" : "Recommend for finance approval"}</Button>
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
      <Card title="Comparison (latest revision counts)">
        <div className="-mx-2 overflow-x-auto">
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead className="text-xs uppercase tracking-wide text-slate-500">
              <tr><th className="px-2 py-2">Supplier</th><th className="px-2 py-2 text-right">Total</th><th className="px-2 py-2 text-right">Advance</th><th className="px-2 py-2">Arrival</th><th className="px-2 py-2">Status</th><th className="px-2 py-2">Revs</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {results.map((r) => (
                <tr key={r.supplierId} className={cx("cursor-pointer hover:bg-slate-50", winner?.supplierId === r.supplierId && "bg-emerald-50/60")} onClick={() => setExpanded(expanded === r.supplierId ? null : r.supplierId)}>
                  <td className="px-2 py-2.5 font-medium">{r.name}</td>
                  <td className="px-2 py-2.5 text-right tabular-nums">{r.latest ? formatLakh(r.latest.totalPaise) : "—"}</td>
                  <td className="px-2 py-2.5 text-right tabular-nums">{r.latest ? `${r.latest.fields.advancePercent}%` : "—"}</td>
                  <td className="px-2 py-2.5">{r.latest ? formatDate(r.latest.fields.arrivalDate) : "—"}</td>
                  <td className="px-2 py-2.5">{r.latest ? <EligibilityBadge e={r.latest.eligibility} /> : <span className="text-xs text-slate-400">No bid</span>}</td>
                  <td className="px-2 py-2.5">{r.versions.length > 1 ? <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-xs font-semibold text-indigo-800">{r.versions.length} revised</span> : r.versions.length}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-xs text-slate-500">Select a supplier to see every revision and the rule-by-rule result.</p>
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
