"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Button, Card, Countdown, EligibilityBadge, ErrorBanner, Field, FindingsList, Shell, Stat, cx, inputCls, useServerClock } from "@/components/ui";
import { api, ApiRequestError } from "@/lib/api-client";
import { AssistCard } from "@/components/ai";
import type { BidReceipt, BidVersion, SupplierAssist, SupplierRfqViewV2 as SupplierRfqView } from "@/lib/contract";
import { formatDate, formatINR, formatIST, formatLakh, rupeesInputToPaise } from "@/lib/format";

type Tri = "yes" | "no" | "";
type Form = { unitPrice: string; arrivalDate: string; advancePercent: string; spec: Tri; warranty: Tri; gst: Tri };
const EMPTY: Form = { unitPrice: "", arrivalDate: "", advancePercent: "", spec: "", warranty: "", gst: "" };
const tri = (b: boolean | null): Tri => (b === null ? "" : b ? "yes" : "no");
const unTri = (t: Tri): boolean | null => (t === "" ? null : t === "yes");

// Fictional demo offers from docs/runbooks/demo.md
const EXAMPLES: Record<string, Form> = {
  A: { unitPrice: "104000", arrivalDate: "2026-12-26", advancePercent: "100", spec: "yes", warranty: "yes", gst: "yes" },
  B: { unitPrice: "108000", arrivalDate: "2026-12-27", advancePercent: "20", spec: "yes", warranty: "yes", gst: "yes" },
  C: { unitPrice: "112000", arrivalDate: "2026-12-28", advancePercent: "0", spec: "yes", warranty: "yes", gst: "yes" },
};

function fromVersion(v: BidVersion): Form {
  return {
    unitPrice: String(v.fields.unitPricePaise / 100), arrivalDate: v.fields.arrivalDate, advancePercent: String(v.fields.advancePercent),
    spec: tri(v.fields.matchesSpecAndQuantity), warranty: tri(v.fields.manufacturerWarranty), gst: tri(v.fields.gstInvoice),
  };
}

function TriSelect({ value, onChange, disabled, yes = "Yes", no = "No" }: { value: Tri; onChange: (t: Tri) => void; disabled?: boolean; yes?: string; no?: string }) {
  return (
    <div className="grid grid-cols-3 gap-1 rounded-xl border border-slate-300 bg-slate-50 p-1 text-sm">
      {([["yes", yes], ["no", no], ["", "Not declared"]] as [Tri, string][]).map(([v, l]) => (
        <button key={l} type="button" disabled={disabled} onClick={() => onChange(v)}
          className={cx("rounded-lg px-2 py-1.5 font-medium transition", value === v ? "bg-white shadow-sm ring-1 ring-slate-200" : "text-slate-500 hover:text-slate-800")}>{l}</button>
      ))}
    </div>
  );
}

export default function SupplierPage() {
  const [view, setView] = useState<SupplierRfqView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [form, setForm] = useState<Form>(EMPTY);
  const [editing, setEditing] = useState(true);
  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState<BidReceipt | null>(null);
  const [acking, setAcking] = useState(false);
  const [assist, setAssist] = useState<SupplierAssist | null>(null);
  const [baseRev, setBaseRev] = useState(0); // revision the form was started from; server rejects if stale
  const [, setSessionKey] = useState<string | null>(null);

  const load = useCallback(async (resetForm = false) => {
    try {
      const v = await api.supplierRfq();
      const key = `${v.supplier.id}:${v.rfq.id}`;
      setSessionKey((prev) => {
        if (prev && prev !== key) { resetForm = true; setError("This browser now holds a different invitation. Reloaded that supplier's offer."); }
        return key;
      });
      setView(v);
      const latest = v.versions.at(-1);
      if (resetForm) { setBaseRev(latest?.revision ?? 0); if (latest) { setForm(fromVersion(latest)); setEditing(false); } else { setForm(EMPTY); setEditing(true); } }
    } catch (e) { setLoadError(e instanceof ApiRequestError && e.status === 401 ? "No active invitation in this browser. Open the private link the buyer sent you." : (e as Error).message); }
  }, []);
  useEffect(() => { load(true); }, [load]);
  useEffect(() => { const t = setInterval(() => load(false), 5000); return () => clearInterval(t); }, [load]);

  const now = useServerClock(view?.rfq.serverNow);
  const closed = !view || view.rfq.state !== "OPEN" || now >= new Date(view.rfq.closesAt).getTime();
  const latest = view?.versions.at(-1) ?? null;
  const latestId = latest?.id;
  useEffect(() => { if (latestId) api.supplierAssist().then(setAssist).catch(() => setAssist(null)); else setAssist(null); }, [latestId]);
  const p = view?.rfq.policy;
  const unitPaise = rupeesInputToPaise(form.unitPrice);
  const totalPaise = unitPaise && p ? unitPaise * p.quantity : null;
  const adv = Number(form.advancePercent);
  const advancePaise = totalPaise != null && form.advancePercent !== "" && Number.isInteger(adv) ? Math.floor((totalPaise * adv) / 100) : null;
  const valid = unitPaise !== null && unitPaise > 0 && /^\d{4}-\d{2}-\d{2}$/.test(form.arrivalDate) && form.advancePercent !== "" && Number.isInteger(adv) && adv >= 0 && adv <= 100;

  async function submit() {
    if (!view || !valid || unitPaise === null) return;
    setBusy(true); setError(null);
    try {
      const r = await api.submitBid({
        expectedRevision: baseRev,
        matchesSpecAndQuantity: unTri(form.spec), unitPricePaise: unitPaise, arrivalDate: form.arrivalDate,
        advancePercent: adv, manufacturerWarranty: unTri(form.warranty), gstInvoice: unTri(form.gst),
      });
      setReceipt(r); setEditing(false); setBaseRev(r.revision);
      await load(false);
    } catch (e) {
      const err = e as ApiRequestError;
      setError(err.code === "STALE_REVISION" ? "Your offer was changed elsewhere (another tab or device). We loaded the latest revision; review it and revise again if needed." : err.message);
      if (err.code === "STALE_REVISION") await load(true);
    } finally { setBusy(false); }
  }

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));

  if (loadError && !view) return <Shell role="supplier"><Card className="mx-auto max-w-md text-center"><p className="text-slate-700">{loadError}</p></Card></Shell>;
  if (!view || !p) return <Shell role="supplier"><p className="text-sm text-slate-500">Loading…</p></Shell>;

  const shown = receipt && latest && receipt.id === latest.id ? receipt : latest;
  function applyCounteroffer(co: NonNullable<SupplierAssist["counteroffer"]>) {
    if (!shown) return;
    const next = { ...fromVersion(shown) };
    for (const c of co.changes) {
      if (c.field === "unitPricePaise" && typeof c.to === "number") next.unitPrice = String(c.to / 100);
      if (c.field === "arrivalDate" && typeof c.to === "string") next.arrivalDate = c.to;
      if (c.field === "advancePercent" && typeof c.to === "number") next.advancePercent = String(c.to);
      if (c.field === "matchesSpecAndQuantity") next.spec = "yes";
      if (c.field === "manufacturerWarranty") next.warranty = "yes";
      if (c.field === "gstInvoice") next.gst = "yes";
    }
    setForm(next); setBaseRev(shown.revision); setEditing(true); setError(null);
  }
  const fails = shown?.findings.filter((f) => f.status !== "PASS") ?? [];
  const advFail = shown?.findings.find((f) => f.rule === "ADVANCE" && f.status === "FAIL");

  return (
    <Shell role="supplier">
      <div className="mb-5">
        <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Invitation for {view.supplier.name} · from {view.rfq.buyerName}</p>
        <h1 className="text-2xl font-bold tracking-tight">{view.rfq.title}</h1>
      </div>

      {view.order && (
        <Card className="mb-6 border-indigo-300 bg-indigo-50">
          <p className="text-xs font-semibold uppercase tracking-wide text-indigo-700">You were awarded a sandbox purchase order</p>
          <p className="mt-1 font-mono text-xl font-bold">{view.order.poNumber}</p>
          <p className="text-sm text-slate-700">{formatINR(view.order.totalPaise)} · revision {view.order.revision} · {view.order.advancePercent}% advance ({formatLakh(view.order.advancePaise)}) · approved {formatIST(view.order.approvedAt)}</p>
          <p className="mt-1 text-xs text-slate-500">Sandbox only. No money moves and no real order is placed.</p>
          <Link href="/supplier/order" className="mt-2 inline-block text-sm font-semibold text-indigo-700 hover:underline">View purchase order document →</Link>
          {view.order.status === "ACKNOWLEDGED" ? (
            <p className="mt-3 inline-flex rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-800">✓ You acknowledged this order · {formatIST(view.order.acknowledgedAt)}</p>
          ) : (
            <Button className="mt-3" disabled={acking} onClick={async () => { setAcking(true); setError(null); try { await api.acknowledgeOrder(); await load(false); } catch (e) { setError((e as Error).message); } finally { setAcking(false); } }}>
              {acking ? "Acknowledging…" : "Acknowledge purchase order"}
            </Button>
          )}
        </Card>
      )}

      {!editing && error && <div className="mb-4"><ErrorBanner error={error} /></div>}
      <div className="grid gap-6 lg:grid-cols-5">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{closed ? "Bidding closed" : "Bidding closes in"}</p>
                <Countdown closesAt={view.rfq.closesAt} serverNow={view.rfq.serverNow} size="lg" />
              </div>
              <p className="text-right text-xs text-slate-500">Deadline<br /><b className="text-slate-700">{formatIST(view.rfq.closesAt, true)}</b></p>
            </div>
          </Card>
          <Card title="What the buyer requires">
            <ul className="space-y-2 text-sm">
              <li><b>{p.quantity} ×</b> {p.itemDescription}</li>
              <li>Arrive in <b>{p.deliveryCity}</b> by <b>{formatDate(p.deliverByDate)}</b> (inclusive)</li>
              <li>Order total at most <b>{formatINR(p.maxTotalPaise)}</b>, including tax and delivery</li>
              <li>Advance payment at most <b>{p.maxAdvancePercent}%</b></li>
              {p.requireWarranty && <li>Manufacturer warranty included</li>}
              {p.requireGstInvoice && <li>GST invoice provided</li>}
            </ul>
            <p className="mt-3 text-xs text-slate-500">Every invited supplier sees the same rules and deadline. Your price is visible only to you until bidding closes. You never see other suppliers' bids.</p>
          </Card>
        </div>

        <div className="space-y-6 lg:col-span-3">
          {shown && !editing && (
            <Card title={<span className="flex items-center gap-2">Your offer · revision {shown.revision} <EligibilityBadge e={shown.eligibility} /></span>}>
              {advFail && (
                <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-4">
                  <p className="font-semibold text-rose-900">Advance exceeds policy.</p>
                  <p className="mt-1 text-sm text-rose-900">You asked for {String(advFail.actual)}% upfront ({formatLakh(shown.advancePaise)}). This buyer allows up to {p.maxAdvancePercent}%. {closed ? "" : "You can revise your offer before bidding closes."}</p>
                  {!closed && (
                    <Button className="mt-3" variant="danger" onClick={() => { setForm({ ...fromVersion(shown), advancePercent: String(p.maxAdvancePercent) }); setBaseRev(shown.revision); setEditing(true); setError(null); }}>
                      Revise to {p.maxAdvancePercent}% advance
                    </Button>
                  )}
                </div>
              )}
              <div className="grid gap-3 sm:grid-cols-3">
                <Stat label="Total" value={formatLakh(shown.totalPaise)} sub={`${formatINR(shown.fields.unitPricePaise)} / unit`} />
                <Stat label="Advance" value={`${shown.fields.advancePercent}%`} sub={formatLakh(shown.advancePaise)} />
                <Stat label="Arrival" value={formatDate(shown.fields.arrivalDate)} />
              </div>
              <div className="mt-4"><FindingsList findings={shown.findings} compact /></div>
              <div className="mt-4 flex flex-col gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-xs text-slate-500">Receipt: revision {shown.revision}, received {formatIST(shown.submittedAt, true)} (server time).</p>
                {!closed && <Button variant="secondary" onClick={() => { setForm(fromVersion(shown)); setBaseRev(shown.revision); setEditing(true); setError(null); }}>{fails.length ? "Edit offer" : "Revise offer"}</Button>}
              </div>
            </Card>
          )}

          {assist && !editing && shown && assist.revision === shown.revision && <AssistCard assist={assist} closed={closed} onApply={applyCounteroffer} />}
          {editing && !closed && (
            <Card title={latest ? `Revise your offer (creates revision ${baseRev + 1})` : "Submit your quotation"}
              action={!latest && (view as { demo?: boolean } | null)?.demo === true && <select aria-label="Fill example offer" className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs" value="" onChange={(e) => e.target.value && setForm(EXAMPLES[e.target.value]!)}>
                <option value="">Rehearsal: fill a fictional offer…</option><option value="A">Supplier A</option><option value="B">Supplier B</option><option value="C">Supplier C</option></select>}>
              <div className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="All-inclusive unit price (₹)" hint="Includes tax and delivery.">
                    <input inputMode="decimal" className={inputCls} value={form.unitPrice} onChange={(e) => set("unitPrice", e.target.value)} />
                  </Field>
                  <Field label="Arrival date" hint={`Required by ${formatDate(p.deliverByDate)}`}>
                    <input type="date" className={inputCls} value={form.arrivalDate} onChange={(e) => set("arrivalDate", e.target.value)} />
                  </Field>
                  <Field label="Advance payment (%)" hint={`Buyer allows up to ${p.maxAdvancePercent}%`} error={form.advancePercent !== "" && adv > p.maxAdvancePercent ? `Above the ${p.maxAdvancePercent}% limit. Your offer would be ineligible.` : null}>
                    <input inputMode="numeric" className={inputCls} value={form.advancePercent} onChange={(e) => set("advancePercent", e.target.value)} />
                  </Field>
                  <div className="rounded-xl bg-slate-50 p-3 text-sm">
                    <p className="text-xs text-slate-500">Calculated (server confirms)</p>
                    <p>Total: <b>{totalPaise ? formatINR(totalPaise) : "—"}</b></p>
                    <p>Upfront: <b>{advancePaise != null ? formatINR(advancePaise) : "—"}</b></p>
                  </div>
                </div>
                <Field label={`I supply exactly ${p.quantity} × ${p.itemDescription}`}><TriSelect value={form.spec} onChange={(t) => set("spec", t)} /></Field>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Manufacturer warranty included"><TriSelect value={form.warranty} onChange={(t) => set("warranty", t)} /></Field>
                  <Field label="I will provide a GST invoice"><TriSelect value={form.gst} onChange={(t) => set("gst", t)} /></Field>
                </div>
                <ErrorBanner error={error} />
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Button onClick={submit} disabled={!valid || busy} className="sm:flex-1">{busy ? "Submitting…" : latest ? "Submit revision" : "Submit sealed quote"}</Button>
                  {latest && <Button variant="secondary" onClick={() => { setEditing(false); setError(null); }}>Keep current offer</Button>}
                </div>
                {latest && latest.revision !== baseRev && <p className="text-xs font-medium text-amber-700">A newer revision ({latest.revision}) exists. Submitting this form will be rejected; select Keep current offer and revise again.</p>}
                <p className="text-xs text-slate-500">Declarations are self-reported. Your earlier revisions are kept, and the buyer sees them after close.</p>
              </div>
            </Card>
          )}

          {closed && !latest && <Card><p className="text-sm text-slate-600">Bidding has closed. You did not submit a quotation in this round.</p></Card>}
          {closed && latest && !view.order && <p className="text-center text-sm text-slate-500">Bidding has closed. Your latest revision is final. The buyer decides after reviewing all offers.</p>}

          {view.versions.length > 1 && (
            <Card title="Your revision history">
              <ul className="space-y-2 text-sm">
                {[...view.versions].reverse().map((v) => (
                  <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2">
                    <span>Rev {v.revision} · {formatLakh(v.totalPaise)} · {v.fields.advancePercent}% advance</span>
                    <span className="flex items-center gap-2 text-xs text-slate-500">{formatIST(v.submittedAt, true)} <EligibilityBadge e={v.eligibility} /></span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>
    </Shell>
  );
}
