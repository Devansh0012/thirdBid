"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useSession } from "@/components/app-shell";
import { Button, Card, ErrorBanner, Field, cx, inputCls } from "@/components/ui";
import { api, handleAuthError } from "@/lib/api-client";
import { PolicySchema, type ParseResponse, type Policy } from "@/lib/contract";
import { formatINR, rupeesInputToPaise } from "@/lib/format";

const EXAMPLES: { label: string; text: string }[] = [
  { label: "Laptops · Bengaluru", text: "We need 50 MacBook Air M5 laptops, 15-inch, 24 GB RAM and 512 GB SSD, delivered to Bengaluru by 29 December 2026. Maximum ₹60 lakh including taxes and delivery. Require a manufacturer warranty, GST invoice and no more than 30% advance. We need three eligible suppliers." },
  { label: "Office chairs · Pune", text: "We need 120 ergonomic office chairs with mesh back, adjustable armrests and lumbar support for our Pune office, delivered within 3 weeks. Budget ₹9,500 per chair including GST and delivery. 3-year manufacturer warranty, GST invoice, maximum 20% advance. We need at least three eligible suppliers." },
  { label: "Packaging · Chennai", text: "Looking for 25,000 corrugated shipping boxes, 5-ply, 18 x 12 x 10 inches, printed with our logo in one colour, delivered to our Chennai warehouse within 30 days. Total budget up to ₹6.5 lakh. GST invoice required, no advance payment. Need two qualified vendors." },
  { label: "Safety gear · Gurugram", text: "Require 800 ISI-marked industrial safety helmets with chin straps for our Gurugram plant by 15 January 2027. Budget ₹350 per helmet all-inclusive, 10% advance maximum, GST invoice and manufacturer warranty required. Minimum three eligible suppliers." },
];

type Form = {
  title: string; itemDescription: string; quantity: string; deliveryCity: string; deliverByDate: string;
  maxTotalRupees: string; maxAdvancePercent: string; requireWarranty: boolean; requireGstInvoice: boolean; minEligibleSuppliers: string;
};
const EMPTY: Form = { title: "", itemDescription: "", quantity: "", deliveryCity: "", deliverByDate: "", maxTotalRupees: "", maxAdvancePercent: "", requireWarranty: false, requireGstInvoice: false, minEligibleSuppliers: "" };

const LABELS: Record<keyof Policy, string> = {
  itemDescription: "Item specification", quantity: "Quantity", deliveryCity: "Delivery city", deliverByDate: "Arrive by (inclusive)",
  maxTotalPaise: "Budget cap (all-inclusive)", maxAdvancePercent: "Maximum advance", requireWarranty: "Manufacturer warranty",
  requireGstInvoice: "GST invoice", minEligibleSuppliers: "Minimum eligible suppliers",
};

export default function NewRequest() {
  const router = useRouter();
  const [text, setText] = useState("");
  const [parsed, setParsed] = useState<ParseResponse | null>(null);
  const [form, setForm] = useState<Form>(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [defaults, setDefaults] = useState<Partial<Policy> | null>(null);

  const { can } = useSession();
  useEffect(() => {
    if (!can("rfq.write")) router.replace("/app/rfqs");
    api.orgPolicy().then((d) => setDefaults(d)).catch(() => {});
  }, [can, router]);

  async function onParse() {
    setBusy(true); setError(null);
    try {
      const r = await api.parse(text);
      setParsed(r);
      const f = { ...Object.fromEntries(Object.entries(defaults ?? {}).filter(([k]) => r.missing.includes(k as keyof Policy))), ...r.fields } as Partial<Policy>;
      setForm({
        title: r.title ?? "",
        itemDescription: f.itemDescription ?? "",
        quantity: f.quantity?.toString() ?? "",
        deliveryCity: f.deliveryCity ?? "",
        deliverByDate: f.deliverByDate ?? "",
        maxTotalRupees: f.maxTotalPaise ? String(f.maxTotalPaise / 100) : "",
        maxAdvancePercent: f.maxAdvancePercent?.toString() ?? "",
        requireWarranty: f.requireWarranty ?? false,
        requireGstInvoice: f.requireGstInvoice ?? false,
        minEligibleSuppliers: f.minEligibleSuppliers?.toString() ?? "",
      });
      setConfirmed(false);
    } catch (e) { if (!handleAuthError(e)) setError((e as Error).message); } finally { setBusy(false); }
  }

  const maxTotalPaise = rupeesInputToPaise(form.maxTotalRupees);
  const candidate = {
    itemDescription: form.itemDescription.trim(),
    quantity: Number(form.quantity),
    deliveryCity: form.deliveryCity.trim(),
    deliverByDate: form.deliverByDate,
    maxTotalPaise: maxTotalPaise ?? 0,
    maxAdvancePercent: form.maxAdvancePercent === "" ? NaN : Number(form.maxAdvancePercent),
    requireWarranty: form.requireWarranty,
    requireGstInvoice: form.requireGstInvoice,
    minEligibleSuppliers: Number(form.minEligibleSuppliers),
  };
  const check = PolicySchema.safeParse(candidate);
  const fieldErr = (k: keyof Policy) => check.success ? null : (check.error.issues.find((i) => i.path[0] === k)?.message ?? null);
  const missing = new Set(parsed?.missing ?? []);
  // Block only when the spec itself is incomplete (missing itemDescription); other questions are advisory.
  const needsClarification = !!parsed && parsed.missing.includes("itemDescription") && form.itemDescription.trim() === (parsed.fields.itemDescription ?? "").trim();
  const ready = check.success && !needsClarification;

  async function onCreate() {
    if (!ready || !check.success) return;
    setBusy(true); setError(null);
    try {
      const title = form.title.trim() || `${check.data.quantity} × ${check.data.itemDescription}`.slice(0, 120);
      const { id } = await api.createRfq({ title, policy: check.data });
      router.push(`/app/rfqs/${id}`);
    } catch (e) { setError((e as Error).message); setBusy(false); }
  }

  const set = <K extends keyof Form>(k: K, v: Form[K]) => { setForm((f) => ({ ...f, [k]: v })); setConfirmed(false); };
  const hint = (k: keyof Policy) => parsed?.evidence[k] ? <>From your text: “<i>{parsed.evidence[k]}</i>”</> : missing.has(k) ? <span className="font-medium text-amber-700">Not found in your text. {parsed?.missingReasons?.[k] ?? "Please fill this in."}</span> : undefined;
  const ring = (k: keyof Policy) => cx(inputCls, missing.has(k) && "border-amber-400 bg-amber-50");

  return (
    <>
      <h1 className="text-2xl font-bold tracking-tight">New request for quotation</h1>
      <p className="mb-6 text-sm text-slate-600">Describe the purchase. ThirdBid suggests the fields; you confirm the rules before any supplier is invited.</p>
      <div className="grid gap-6 lg:grid-cols-5">
        <Card title="1 · Describe what you need" className="lg:col-span-2 lg:self-start">
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={9} className={cx(inputCls, "resize-y leading-relaxed")} aria-label="Purchase description" />
          <div className="mt-3 flex flex-wrap gap-2">
            <Button onClick={onParse} disabled={busy || !text.trim()}>{busy ? <><span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white border-t-transparent" />Extracting…</> : "✦ Extract requirements"}</Button>
            {text && <Button variant="ghost" onClick={() => setText("")}>Clear</Button>}
          </div>
          <p className="mt-4 text-xs font-medium text-slate-500">Try an example</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {EXAMPLES.map((e) => <button key={e.label} onClick={() => setText(e.text)} className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-700 hover:border-slate-300 hover:bg-slate-50">{e.label}</button>)}
          </div>
          <p className="mt-3 text-xs text-slate-500">Your text is treated as data. Nothing in it can approve an order or change a rule without you.</p>
        </Card>

        <Card title="2 · Review requirements and confirm policy" className="lg:col-span-3" action={parsed && <span className="text-xs text-slate-500">{parsed.method === "model" ? `Extracted by AI (${parsed.ai?.model ?? "model"}), evidence-checked` : "Extracted by rules (AI unavailable)"} · {parsed.missing.length} missing{defaults ? " · org defaults applied to gaps" : ""}</span>}>
          {!parsed && !busy && <div className="rounded-lg border border-dashed border-slate-200 p-6 text-center text-sm text-slate-500">Describe what you need on the left, or pick an example. AI proposes the fields, with the exact words it relied on. You confirm everything before any supplier is invited.</div>}
          {!parsed && busy && (
            <div className="space-y-3" aria-live="polite">
              <p className="text-sm text-slate-600">Reading your request, identifying specifications, budget, dates and terms…</p>
              {[0, 1, 2, 3].map((i) => <div key={i} className="h-10 animate-pulse rounded-lg bg-slate-100" />)}
            </div>
          )}
          {parsed && (
            <div className="space-y-4">
              {parsed.questions.length > 0 && (
                <div className={cx("rounded-xl border p-3 text-sm", parsed.missing.includes("itemDescription") ? "border-amber-200 bg-amber-50 text-amber-900" : "border-slate-200 bg-slate-50 text-slate-700")}>
                  <p className="font-semibold">{parsed.missing.includes("itemDescription") ? "Please clarify before inviting suppliers" : "Worth checking (optional)"}</p>
                  <ul className="mt-1 list-inside list-disc">{parsed.questions.map((q) => <li key={q}>{q}</li>)}</ul>
                </div>
              )}
              {(parsed.category || !!parsed.specifications?.length || !!parsed.commercialTerms?.length) && (
                <div className="rounded-xl border border-violet-200 bg-violet-50/60 p-3 text-sm">
                  {parsed.category && <p><span className="font-semibold">Category:</span> {parsed.category}</p>}
                  {!!parsed.specifications?.length && <p className="mt-1"><span className="font-semibold">Specifications:</span> {parsed.specifications.map((x) => `${x.name}: ${x.value}`).join(" · ")}</p>}
                  {!!parsed.commercialTerms?.length && <p className="mt-1"><span className="font-semibold">Other terms noted:</span> {parsed.commercialTerms.map((x) => x.term).join(" · ")} <span className="text-xs text-slate-500">(included in the RFQ document; not auto-checked)</span></p>}
                </div>
              )}
              <Field label="Title"><input className={inputCls} value={form.title} onChange={(e) => set("title", e.target.value)} placeholder="e.g. 50 laptops for engineering" /></Field>
              <Field label={LABELS.itemDescription} hint={hint("itemDescription")} error={form.itemDescription ? fieldErr("itemDescription") : null}>
                <input className={ring("itemDescription")} value={form.itemDescription} onChange={(e) => set("itemDescription", e.target.value)} />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label={LABELS.quantity} hint={hint("quantity")}><input inputMode="numeric" className={ring("quantity")} value={form.quantity} onChange={(e) => set("quantity", e.target.value)} /></Field>
                <Field label={LABELS.deliveryCity} hint={hint("deliveryCity")}><input className={ring("deliveryCity")} value={form.deliveryCity} onChange={(e) => set("deliveryCity", e.target.value)} /></Field>
                <Field label={LABELS.deliverByDate} hint={hint("deliverByDate")}><input type="date" className={ring("deliverByDate")} value={form.deliverByDate} onChange={(e) => set("deliverByDate", e.target.value)} /></Field>
                <Field label={`${LABELS.maxTotalPaise} (₹)`} hint={maxTotalPaise ? <>= {formatINR(maxTotalPaise)} · {hint("maxTotalPaise")}</> : hint("maxTotalPaise")}>
                  <input inputMode="decimal" className={ring("maxTotalPaise")} value={form.maxTotalRupees} onChange={(e) => set("maxTotalRupees", e.target.value)} />
                </Field>
                <Field label={`${LABELS.maxAdvancePercent} (%)`} hint={hint("maxAdvancePercent")}><input inputMode="numeric" className={ring("maxAdvancePercent")} value={form.maxAdvancePercent} onChange={(e) => set("maxAdvancePercent", e.target.value)} /></Field>
                <Field label={LABELS.minEligibleSuppliers} hint={hint("minEligibleSuppliers")}><input inputMode="numeric" className={ring("minEligibleSuppliers")} value={form.minEligibleSuppliers} onChange={(e) => set("minEligibleSuppliers", e.target.value)} /></Field>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row sm:gap-6">
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-indigo-600" checked={form.requireWarranty} onChange={(e) => set("requireWarranty", e.target.checked)} /> Require manufacturer warranty</label>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-indigo-600" checked={form.requireGstInvoice} onChange={(e) => set("requireGstInvoice", e.target.checked)} /> Require GST invoice</label>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                <label className="flex items-start gap-2 text-sm">
                  <input type="checkbox" className="mt-0.5 h-4 w-4 accent-indigo-600" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} disabled={!ready} />
                  <span>I confirm these rules. Once bidding opens, they are frozen and every supplier sees the same terms and deadline.</span>
                </label>
                {needsClarification && <p className="mt-2 text-xs text-amber-700">Answer the clarification above by updating the item specification before saving.</p>}
                {!check.success && <p className="mt-2 text-xs text-amber-700">Complete all fields to continue: {[...new Set(check.error.issues.map((i) => LABELS[i.path[0] as keyof Policy] ?? String(i.path[0])))].join(", ")}.</p>}
              </div>
              <ErrorBanner error={error} />
              <Button onClick={onCreate} disabled={!ready || !confirmed || busy} className="w-full sm:w-auto">Save confirmed request →</Button>
            </div>
          )}
          {!parsed && <ErrorBanner error={error} />}
        </Card>
      </div>
    </>
  );
}
