"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { PolicySchema, type CommercialTerm, type FieldReview, type ParseResponse, type Policy, type PolicyKey, type SourceSpan } from "@/lib/contract";
import { formatDate, formatINR, rupeesInputToPaise } from "@/lib/format";
import { Button, ErrorBanner, cx, inputCls } from "./ui";

/**
 * Request review. Model or rules output is a proposal; the buyer's corrections are a separate overlay
 * that survives re-reads. Nothing is confirmed until every mandatory decision is resolved and the buyer
 * ticks the confirmation for exactly the text and values on screen.
 */
type Provenance = "stated" | "derived" | "unknown" | "conflict" | "unclear" | "buyer_edit" | "org_default";
type Correction = { source: "buyer_edit" | "org_default"; raw: string };
type Corrections = Partial<Record<PolicyKey, Correction>>;
type Read = { text: string; response: ParseResponse; at: string };
type Draft = { v: 2; text: string; title: string; corrections: Corrections; read: Read | null; reopened: PolicyKey[]; pinned: PolicyKey[]; proposals: Partial<Record<PolicyKey, unknown>> };

const KEYS: PolicyKey[] = ["itemDescription", "quantity", "deliveryCity", "deliverByDate", "maxTotalPaise", "maxAdvancePercent", "requireWarranty", "requireGstInvoice", "minEligibleSuppliers"];
export const LABELS: Record<PolicyKey, string> = {
  itemDescription: "Item and specification", quantity: "Quantity", deliveryCity: "Delivery city", deliverByDate: "Arrive by (inclusive)",
  maxTotalPaise: "Budget cap for the whole order", maxAdvancePercent: "Maximum advance", requireWarranty: "Manufacturer warranty",
  requireGstInvoice: "GST invoice", minEligibleSuppliers: "Eligible quotes needed to approve",
};
const QUESTIONS: Record<PolicyKey, string> = {
  itemDescription: "What single item should suppliers quote for?", quantity: "How many units?", deliveryCity: "Which city receives the order?",
  deliverByDate: "What calendar date must delivery arrive by?", maxTotalPaise: "What is the all-inclusive budget cap for the whole order?",
  maxAdvancePercent: "What is the most you will pay upfront, as a percentage?", requireWarranty: "Must quotes include a manufacturer warranty?",
  requireGstInvoice: "Must suppliers provide a GST invoice?", minEligibleSuppliers: "How many eligible quotes do you need before approving an order?",
};
const TAG: Record<Provenance, [string, string]> = {
  stated: ["From your text", "border-slate-300 text-slate-700"],
  derived: ["Calculated", "border-slate-300 text-slate-700"],
  buyer_edit: ["Your edit", "border-slate-900 bg-slate-900 text-white"],
  org_default: ["Organisation default, accepted", "border-slate-300 bg-slate-100 text-slate-700"],
  unknown: ["Not stated", "border-amber-300 bg-amber-50 text-amber-900"],
  conflict: ["Conflicting", "border-rose-300 bg-rose-50 text-rose-800"],
  unclear: ["Unclear", "border-rose-300 bg-rose-50 text-rose-800"],
};
const BOOL_KEYS = new Set<PolicyKey>(["requireWarranty", "requireGstInvoice"]);

export function toRaw(k: PolicyKey, v: unknown): string {
  if (v === undefined || v === null) return "";
  if (BOOL_KEYS.has(k)) return v ? "yes" : "no";
  if (k === "maxTotalPaise") return new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format((v as number) / 100);
  return String(v);
}
export function fromRaw(k: PolicyKey, raw: string): Policy[PolicyKey] | undefined {
  const s = raw.trim();
  if (s === "") return undefined;
  if (BOOL_KEYS.has(k)) return s === "yes" ? true : s === "no" ? false : undefined;
  if (k === "maxTotalPaise") return rupeesInputToPaise(s) ?? undefined;
  if (k === "quantity" || k === "maxAdvancePercent" || k === "minEligibleSuppliers") return /^\d+$/.test(s) ? Number(s) : undefined;
  return s;
}
export function display(k: PolicyKey, v: unknown): string {
  if (v === undefined) return "—";
  if (BOOL_KEYS.has(k)) return v ? "Required" : "Not required";
  if (k === "maxTotalPaise") return formatINR(v as number);
  if (k === "maxAdvancePercent") return `${v}%`;
  if (k === "deliverByDate") return formatDate(v as string);
  return String(v);
}
/** A stored reading is trusted only if every field has a known status and well-formed sources. */
function validReview(r: unknown): boolean {
  if (!r || typeof r !== "object") return false;
  return KEYS.every(k => {
    const f = (r as Record<string, FieldReview | undefined>)[k];
    return !!f && ["stated", "derived", "unknown", "conflict"].includes(f.status) && Array.isArray(f.sources)
      && f.sources.every(x => x && typeof x.quote === "string" && Number.isInteger(x.start) && Number.isInteger(x.end));
  });
}
const valid = (k: PolicyKey, v: unknown) => v !== undefined && PolicySchema.shape[k].safeParse(v).success;
const emptyReview = (): Record<PolicyKey, FieldReview> => Object.fromEntries<FieldReview>(KEYS.map(k => [k, { status: "unknown", sources: [] }])) as Record<PolicyKey, FieldReview>;

function SourceText({ read, review, terms, active, onPick }: { read: Read; review: Record<PolicyKey, FieldReview>; terms: CommercialTerm[]; active: PolicyKey | null; onPick: (k: PolicyKey) => void }) {
  const spans: (SourceSpan & { key?: PolicyKey; conflict?: boolean })[] = [];
  for (const k of KEYS) for (const s of review[k].sources) spans.push({ ...s, key: k, conflict: review[k].status === "conflict" });
  for (const t of terms) for (const s of t.sources ?? []) spans.push(s);
  const text = read.text;
  const ok = spans.filter(s => s.start >= 0 && s.end <= text.length && s.start < s.end && text.slice(s.start, s.end) === s.quote);
  const cuts = [...new Set([0, text.length, ...ok.flatMap(s => [s.start, s.end])])].sort((a, b) => a - b);
  const parts: React.ReactNode[] = [];
  for (let i = 0; i < cuts.length - 1; i++) {
    const [a, b] = [cuts[i]!, cuts[i + 1]!];
    const cover = ok.filter(s => s.start <= a && s.end >= b);
    const piece = text.slice(a, b);
    if (!cover.length) { parts.push(piece); continue; }
    const key = cover.find(s => s.key === active)?.key ?? cover.find(s => s.key)?.key;
    const isActive = !!active && cover.some(s => s.key === active);
    parts.push(key
      ? <mark key={a} role="button" tabIndex={0} aria-label={`${piece}: show ${LABELS[key].toLowerCase()}`} className={cover.some(s => s.conflict) ? "conflict cursor-pointer" : "evidence cursor-pointer"} data-active={isActive}
          onClick={() => onPick(key)} onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onPick(key); } }}>{piece}</mark>
      : <mark key={a} className="evidence" data-active={false}>{piece}</mark>);
  }
  return <p className="whitespace-pre-wrap text-[15px] leading-7 text-slate-800">{parts}</p>;
}

/**
 * Phrases of the request that no rule or recorded term relied on, kept only when they look like requirements
 * (numbers, model codes, brand-like words, "equivalent", "onsite", …). Greetings and filler are dropped.
 */
export function leftovers(text: string, spans: SourceSpan[]): string[] {
  const covered = new Array<boolean>(text.length).fill(false);
  for (const s of spans) if (s.start >= 0 && s.end <= text.length && text.slice(s.start, s.end) === s.quote) for (let i = s.start; i < s.end; i++) covered[i] = true;
  const out: string[] = [];
  const re = /[^.!?;\n—–]+/g;
  for (let m: RegExpExecArray | null; (m = re.exec(text));) {
    let frag = "";
    for (let i = m.index; i < m.index + m[0].length; i++) frag += covered[i] ? " " : text[i];
    frag = frag.replace(/\s+/g, " ").replace(/^[\s,:&+-]+|[\s,:&+-]+$/g, "").replace(/\s+,/g, ",");
    const words = frag.split(" ").filter(w => /[a-z0-9]/i.test(w));
    if (words.length < 2) continue;
    const meaningful = /\d/.test(frag) || /\b(equivalent|brand|make|model|onsite|install|certified|ISI|BIS|grade|spec|colour|color|size|or similar)\b/i.test(frag) || words.slice(1).some(w => /^[A-Z][A-Za-z]+/.test(w) && !/^(I|We|Pls|Please|Hi|Thanks|Regards)$/.test(w));
    if (meaningful) out.push(frag);
  }
  return out;
}

function Tag({ p }: { p: Provenance }) {
  const [label, cls] = TAG[p];
  return <span className={cx("inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[11px] font-medium", cls)}>{label}</span>;
}

function Control({ k, raw, onChange, id, invalid }: { k: PolicyKey; raw: string; onChange: (raw: string) => void; id: string; invalid?: boolean }) {
  if (BOOL_KEYS.has(k)) {
    return (
      <div role="radiogroup" aria-labelledby={id + "-label"} className="inline-flex overflow-hidden rounded-md border border-slate-300 bg-white text-sm">
        {(["yes", "no"] as const).map(v => (
          <label key={v} className={cx("cursor-pointer px-3 py-1.5 has-[:focus-visible]:outline has-[:focus-visible]:outline-2", raw === v ? "bg-slate-900 text-white" : "text-slate-700 hover:bg-slate-100")}>
            <input type="radio" className="sr-only" id={v === "yes" ? id : undefined} name={id} value={v} checked={raw === v} onChange={() => onChange(v)} />{v === "yes" ? "Required" : "Not required"}
          </label>
        ))}
      </div>
    );
  }
  const common = { id, "aria-labelledby": id + "-label", value: raw, onChange: (e: React.ChangeEvent<HTMLInputElement>) => onChange(e.target.value), "aria-invalid": invalid || undefined, className: cx(inputCls, "num", invalid && "border-rose-400") };
  if (k === "deliverByDate") return <input type="date" {...common} />;
  if (k === "maxTotalPaise") return <div className="flex items-center gap-2"><span className="text-slate-500" aria-hidden>₹</span><input inputMode="decimal" {...common} /></div>;
  if (k === "maxAdvancePercent") return <div className="flex items-center gap-2"><input inputMode="numeric" {...common} /><span className="text-slate-500" aria-hidden>%</span></div>;
  if (k === "quantity" || k === "minEligibleSuppliers") return <input inputMode="numeric" {...common} />;
  if (k === "itemDescription") return <textarea {...(common as unknown as React.TextareaHTMLAttributes<HTMLTextAreaElement>)} onChange={e => onChange(e.target.value)} rows={2} maxLength={300} className={cx(inputCls, "resize-y", invalid && "border-rose-400")} />;
  return <input {...common} />;
}

export function RequestReview({ parse, defaults, draftKey, onSave, initialText = "", examples = [], sample }: {
  parse: (text: string) => Promise<ParseResponse>;
  defaults?: Partial<Policy> | null;
  draftKey?: string;
  onSave?: (input: { title: string; policy: Policy }) => Promise<void>;
  initialText?: string;
  examples?: { label: string; text: string }[];
  sample?: boolean;
}) {
  const [text, setText] = useState(initialText);
  const [title, setTitle] = useState("");
  const [read, setRead] = useState<Read | null>(null);
  const [corrections, setCorrections] = useState<Corrections>({});
  const [proposals, setProposals] = useState<Partial<Record<PolicyKey, unknown>>>({});
  // Corrected fields whose evidence changed on a re-read. They count as undecided until the buyer acts again.
  const [reopened, setReopened] = useState<PolicyKey[]>([]);
  // Fields shown as decisions for the current reading. Fixed until the next reading so nothing moves while edited.
  const [pinned, setPinned] = useState<PolicyKey[]>([]);
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [confirmedFor, setConfirmedFor] = useState<string | null>(null);
  const [active, setActive] = useState<PolicyKey | null>(null);
  const [editing, setEditing] = useState(true);
  const [showSource, setShowSource] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [restored, setRestored] = useState(false);
  const seq = useRef(0);

  // Drafts live in sessionStorage under a key scoped to the signed-in user and organisation.
  useEffect(() => {
    if (!draftKey) { setRestored(true); return; }
    try {
      const d = JSON.parse(sessionStorage.getItem(draftKey) ?? "null") as Draft | null;
      const isKeys = (x: unknown): x is PolicyKey[] => Array.isArray(x) && x.every(k => KEYS.includes(k as PolicyKey));
      const okCorrections = (c: unknown): c is Corrections => !!c && typeof c === "object" && Object.entries(c as object).every(([k, v]) =>
        KEYS.includes(k as PolicyKey) && !!v && typeof v === "object" && typeof (v as Correction).raw === "string" && ["buyer_edit", "org_default"].includes((v as Correction).source));
      const ok = d && d.v === 2 && typeof d.text === "string" && typeof d.title === "string" && okCorrections(d.corrections) && isKeys(d.reopened) && isKeys(d.pinned)
        && !!d.proposals && typeof d.proposals === "object" && (d.read === null || (typeof d.read?.text === "string" && typeof d.read?.response?.fields === "object" && validReview(d.read.response.review)));
      if (d && ok) { setText(d.text); setTitle(d.title); setCorrections(d.corrections); setRead(d.read); setEditing(!d.read); setReopened(d.reopened); setPinned(d.pinned); setProposals(d.proposals); }
      // An older or damaged draft keeps only its text; nothing in it may count as reviewed.
      else if (d) { sessionStorage.removeItem(draftKey); if (typeof (d as { text?: unknown }).text === "string") setText((d as { text: string }).text); }
    } catch { /* ignore a corrupt draft */ }
    setRestored(true);
  }, [draftKey]);
  useEffect(() => {
    if (!draftKey || !restored) return;
    const d: Draft = { v: 2, text, title, corrections, read, reopened, pinned, proposals };
    try { if (!text && !read) sessionStorage.removeItem(draftKey); else sessionStorage.setItem(draftKey, JSON.stringify(d)); }
    catch { /* storage unavailable or full: the draft stays in memory for this tab */ }
  }, [draftKey, restored, text, title, corrections, read, reopened, pinned, proposals]);

  const response = read?.response;
  const review = response?.review ?? emptyReview();
  const stale = !!read && read.text !== text;

  const proposed = (k: PolicyKey): unknown => {
    const r = review[k];
    if (r.status !== "stated" && r.status !== "derived") return undefined;
    return response?.fields[k];
  };
  const values = useMemo(() => {
    const out: Partial<Record<PolicyKey, unknown>> = {};
    for (const k of KEYS) out[k] = corrections[k] ? fromRaw(k, corrections[k]!.raw) : proposed(k);
    // A calculated budget follows the quantity until the buyer edits the budget itself.
    const calc = response?.calculation;
    if (!corrections.maxTotalPaise && review.maxTotalPaise.status === "derived" && calc && typeof out.quantity === "number" && out.quantity > 0) {
      const total = calc.unitPaise * out.quantity;
      out.maxTotalPaise = Number.isSafeInteger(total) ? total : undefined;
    }
    return out;
  }, [corrections, response]); // eslint-disable-line react-hooks/exhaustive-deps
  const provenance = (k: PolicyKey): Provenance => corrections[k]?.source ?? review[k].status;
  const open = KEYS.filter(k => (review[k].status === "conflict" && !corrections[k]) || reopened.includes(k) || proposals[k] !== undefined || !valid(k, values[k]));
  // Decisions are fixed per reading so a card never jumps lists while the buyer is typing in it.
  const decisions = KEYS.filter(k => review[k].status === "conflict" || review[k].status === "unknown" || pinned.includes(k) || reopened.includes(k) || !valid(k, proposed(k)));
  const resolved = KEYS.filter(k => !decisions.includes(k));
  const openDecisions = decisions.filter(k => open.includes(k));
  const candidate = Object.fromEntries(KEYS.map(k => [k, values[k]])) as Policy;
  const check = PolicySchema.safeParse(candidate);
  const fingerprint = JSON.stringify({ text, title, candidate });
  const confirmed = confirmedFor === fingerprint;
  const ready = !!read && !busy && !stale && open.length === 0 && check.success;
  const terms = response?.commercialTerms ?? [];
  const unused = read ? leftovers(read.text, [...KEYS.flatMap(k => review[k].sources), ...terms.flatMap(t => t.sources ?? [])]).filter(f => !dismissed.includes(f)) : [];
  const defaultEntries = Object.entries(defaults ?? {}).filter(([k, v]) => KEYS.includes(k as PolicyKey) && valid(k as PolicyKey, v)) as [PolicyKey, unknown][];
  function addToSpecification(fragment: string) {
    const current = (corrections.itemDescription?.raw ?? toRaw("itemDescription", values.itemDescription)).trim();
    const next = (current ? `${current}; ${fragment}` : fragment).slice(0, 300);
    setRaw("itemDescription", next);
    setDismissed(d => [...d, fragment]);
  }

  function setRaw(k: PolicyKey, raw: string, source: Correction["source"] = "buyer_edit") {
    setCorrections(c => ({ ...c, [k]: { source, raw } }));
    setProposals(p => { const n = { ...p }; delete n[k]; return n; });
    setReopened(r => r.filter(x => x !== k));
  }

  async function runRead() {
    const mine = ++seq.current;
    const sent = text;
    setBusy(true); setError(null);
    try {
      const r = await parse(sent);
      if (mine !== seq.current) return; // a newer read superseded this one
      // Keep every buyer correction. Show where the new read disagrees, and let the buyer choose.
      const diff: Partial<Record<PolicyKey, unknown>> = {};
      for (const k of KEYS) {
        const c = corrections[k];
        const st = r.review?.[k]?.status;
        if (c && (st === "stated" || st === "derived") && r.fields[k] !== undefined && r.fields[k] !== fromRaw(k, c.raw)) diff[k] = r.fields[k];
      }
      // Any corrected field whose evidence changed (new conflict, new or different source words) is reopened.
      const quotes = (rv?: FieldReview) => JSON.stringify((rv?.sources ?? []).map(x => x.quote));
      const again = KEYS.filter(k => corrections[k] && (r.review?.[k]?.status === "conflict" || quotes(r.review?.[k]) !== quotes(read?.response.review?.[k])));
      // Keep anything still unresolved from earlier readings; only an explicit buyer action clears it.
      setReopened(prev => [...new Set([...prev.filter(k => corrections[k]), ...again])]);
      setProposals(diff);
      setPinned(prev => [...new Set([...prev.filter(k => corrections[k]), ...again, ...(Object.keys(diff) as PolicyKey[])])]);
      setRead({ text: sent, response: r, at: new Date().toISOString() });
      setEditing(false);
    } catch (e) {
      if (mine !== seq.current) return;
      setError((e as Error).message || "Could not read the request.");
    } finally { if (mine === seq.current) setBusy(false); }
  }

  function manual() {
    setRead({ text, at: new Date().toISOString(), response: { fields: {}, evidence: {}, missing: [...KEYS], questions: [], method: "rules", review: emptyReview(), commercialTerms: [] } });
    setEditing(false); setError(null);
  }

  async function save() {
    if (!onSave || !ready || !confirmed || !check.success) return;
    setSaving(true); setError(null);
    try {
      await onSave({ title: title.trim() || `${check.data.quantity} × ${check.data.itemDescription}`.slice(0, 120), policy: check.data });
    } catch (e) { setError((e as Error).message); setSaving(false); return; }
    try { if (draftKey) sessionStorage.removeItem(draftKey); } catch { /* best effort after a successful save */ }
  }

  const methodNote = !response ? null : response.method === "model"
    ? `Read by Quotient’s rules and cross-checked by AI (${response.ai?.model ?? "model"}). Every value is tied to your words.`
    : response.fallbackReason && response.fallbackReason !== "not_configured"
      ? `AI reading was unavailable (${response.fallbackReason.replace("_", " ")}). Read by Quotient’s rules instead. Check every value.`
      : "Read by Quotient’s rules. Check every value.";

  const sourcePanel = read && (
    <div>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-600">Your request</h2>
        <Button variant="ghost" className="h-8 px-2 text-sm" onClick={() => setEditing(true)}>Edit text</Button>
      </div>
      <div className="mt-2 rounded-lg border border-slate-200 bg-white p-4">
        <SourceText read={read} review={review} terms={terms} active={active} onPick={k => { setActive(k); document.getElementById("field-" + k)?.focus(); }} />
      </div>
      <p className="mt-2 text-xs text-slate-600">Highlighted words are what each value relies on. Select a value to see its source.</p>
    </div>
  );

  const editor = (
    <div>
      <label htmlFor="request-text" className="text-xs font-semibold uppercase tracking-wider text-slate-600">Describe the purchase</label>
      <textarea id="request-text" value={text} onChange={e => { setText(e.target.value); if (busy) { seq.current++; setBusy(false); } }} rows={8} maxLength={5000}
        placeholder="e.g. 20 laptops at ₹65k each for Pune by 15 Jan, advance up to 20%, GST invoice required. Need 3 eligible quotes."
        className={cx(inputCls, "mt-2 resize-y text-[15px] leading-7")} />
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button onClick={runRead} disabled={busy || !text.trim()}>{busy ? "Reading…" : read ? "Read again" : "Read request"}</Button>
        {read && <Button variant="secondary" onClick={() => { setText(read.text); setEditing(false); }} disabled={busy}>Discard text changes</Button>}
        {!read && <Button variant="ghost" onClick={manual} disabled={busy}>Fill in manually</Button>}
      </div>
      {!read && examples.length > 0 && (
        <div className="mt-4">
          <p className="text-xs text-slate-600">Or start from an example</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">{examples.map(e => <button key={e.label} type="button" onClick={() => setText(e.text)} className="rounded-full border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-800 hover:bg-slate-100">{e.label}</button>)}</div>
        </div>
      )}
      <p className="mt-4 text-xs text-slate-600">Your text is treated as data. Nothing written in it can change a rule, pick a supplier or approve an order.</p>
    </div>
  );

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-10">
      <aside className={cx("lg:sticky lg:top-20 lg:self-start", read && !editing && !showSource && "hidden lg:block")}>
        {editing || !read ? editor : sourcePanel}
        {error && (
          <div className="mt-4 space-y-2">
            <ErrorBanner error={`${error} Your text is kept.`} />
            <div className="flex gap-2"><Button variant="secondary" onClick={runRead} disabled={busy}>Try again</Button>{!read && <Button variant="ghost" onClick={manual}>Fill in manually</Button>}</div>
          </div>
        )}
      </aside>

      <section aria-label="Review" className="min-w-0" aria-busy={busy}>
        {/* While a reading is in flight every control is locked, so no decision can race the new evidence. */}
        <fieldset disabled={busy} className="m-0 min-w-0 border-0 p-0">
        {!read && !busy && <div className="rounded-lg border border-dashed border-slate-300 p-6 text-sm text-slate-600">Quotient will propose the rules from your words, show the words it relied on and ask about anything unclear. You confirm every rule before any supplier is invited.</div>}
        {!read && busy && <div className="space-y-3" aria-live="polite"><p className="text-sm text-slate-700">Reading your request…</p>{[0, 1, 2].map(i => <div key={i} className="h-10 animate-pulse rounded-md bg-slate-200/60" />)}</div>}
        {read && (
          <div className="space-y-8">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <span>{methodNote}</span>
              <button type="button" className="font-medium text-slate-900 underline underline-offset-2 lg:hidden" onClick={() => setShowSource(s => !s)} aria-expanded={showSource}>{showSource ? "Hide original request" : "Show original request"}</button>
            </div>
            {!sample && (
              <p className="text-xs text-slate-600">
                {defaultEntries.length
                  ? <>Organisation defaults: {defaultEntries.map(([k, v]) => `${LABELS[k]} ${display(k, v)}`).join(" · ")}. Offered only where your text is silent, and never applied without your click.</>
                  : <>Your organisation has no default rules, so nothing is filled in for you. Admins can set defaults in <Link href="/app/settings/policy" className="underline">Policy defaults</Link>.</>}
              </p>
            )}
            {stale && (
              <div role="status" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
                Your text changed after it was read. Read it again to update the proposals; your edits below are kept. Confirmation is paused until then.
              </div>
            )}

            {decisions.length > 0 && (
              <section aria-labelledby="decisions">
                <h2 id="decisions" className="font-display text-xl font-semibold">Needs your decision <span className="num text-base font-normal text-slate-600">({openDecisions.length ? `${openDecisions.length} of ${decisions.length} left` : "all resolved"})</span></h2>
                <ol className="mt-3 space-y-3">
                  {decisions.map(k => {
                    const done = !open.includes(k);
                    const r = review[k];
                    const def = defaults?.[k];
                    const offerDefault = r.status === "unknown" && def !== undefined && valid(k, def);
                    const raw = corrections[k]?.raw ?? toRaw(k, values[k]);
                    return (
                      <li key={k} className={cx("rounded-lg border bg-white p-4", done ? "border-slate-200" : r.status === "conflict" ? "border-rose-300" : "border-amber-300")} onFocus={() => setActive(k)}>
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <p id={`field-${k}-label`} className="font-semibold">{r.question ?? response?.missingReasons?.[k] ?? QUESTIONS[k]}</p>
                          {done ? <span className="inline-flex items-center gap-2"><span className="text-xs font-medium text-emerald-800">✓ Decided</span><Tag p={provenance(k)} /></span> : <Tag p={r.status === "conflict" ? (r.sources.length > 1 ? "conflict" : "unclear") : "unknown"} />}
                        </div>
                        {r.sources.length > 0 && <p className="mt-1 text-sm text-slate-700">Your text says {r.sources.map((s, i) => <span key={i}>{i > 0 && (i === r.sources.length - 1 ? " and " : ", ")}“<mark className={r.status === "conflict" ? "conflict" : "evidence"}>{s.quote}</mark>”</span>)}.</p>}
                        <div className="mt-3 flex flex-wrap items-center gap-3">
                          <div className="min-w-[12rem] flex-1 sm:max-w-xs"><span className="sr-only">{LABELS[k]}</span><Control k={k} id={`field-${k}`} raw={raw} onChange={v => setRaw(k, v)} invalid={!!raw && !valid(k, fromRaw(k, raw))} /></div>
                          {offerDefault && <Button variant="secondary" onClick={() => setRaw(k, toRaw(k, def), "org_default")}>Use organisation default: {display(k, def)}</Button>}
                        </div>
                        {k === "maxTotalPaise" && valid(k, fromRaw(k, raw)) && <p className="num mt-1.5 text-sm text-slate-800" aria-live="polite">= {formatINR(fromRaw(k, raw) as number)} for the whole order, including tax and delivery</p>}
                        {k === "deliverByDate" && valid(k, fromRaw(k, raw)) && <p className="mt-1.5 text-sm text-slate-800" aria-live="polite">Arrive on or before {formatDate(fromRaw(k, raw) as string)}</p>}
                        {(reopened.includes(k) || proposals[k] !== undefined) && (
                          <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-amber-950">
                            {reopened.includes(k) ? "Your text changed here since you set this value. Check it again." : `The new reading proposes ${display(k, proposals[k])}.`}
                            {valid(k, values[k]) && <button type="button" className="font-semibold underline" onClick={() => { setReopened(r => r.filter(x => x !== k)); setProposals(p => { const n = { ...p }; delete n[k]; return n; }); }}>Keep {display(k, values[k])}</button>}
                            {proposals[k] !== undefined && <button type="button" className="underline" onClick={() => { setCorrections(c => { const n = { ...c }; delete n[k]; return n; }); setReopened(r => r.filter(x => x !== k)); setProposals(p => { const n = { ...p }; delete n[k]; return n; }); }}>Use {display(k, proposals[k])} from the new reading</button>}
                          </p>
                        )}
                        {k === "itemDescription" && terms.some(t => t.kind === "multi_item") && <p className="mt-2 text-xs text-slate-700">Quotient compares one item per request. Choose one item here and create a separate request for the rest.</p>}
                      </li>
                    );
                  })}
                </ol>
              </section>
            )}

            {unused.length > 0 && (
              <section aria-labelledby="unused" className="rounded-lg border border-slate-300 bg-white p-4">
                <h2 id="unused" className="font-semibold">Not turned into a rule</h2>
                <p className="mt-1 text-sm text-slate-700">Quotient did not use these words from your request. Suppliers will not see them unless you add them to the item specification.</p>
                <ul className="mt-3 space-y-2">
                  {unused.map(f => (
                    <li key={f} className="flex flex-col gap-2 rounded-md bg-slate-100 px-3 py-2 text-sm sm:flex-row sm:items-center sm:justify-between">
                      <span className="text-slate-900">“{f}”</span>
                      <span className="flex shrink-0 gap-2">
                        <Button variant="secondary" className="h-8 px-2.5 text-xs" onClick={() => addToSpecification(f)}>Add to item specification</Button>
                        <Button variant="ghost" className="h-8 px-2 text-xs" onClick={() => setDismissed(d => [...d, f])}>Not needed</Button>
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <section aria-labelledby="rules">
              <h2 id="rules" className="font-display text-xl font-semibold">Rules every quote must meet</h2>
              <p className="mt-1 text-sm text-slate-600">Suppliers see these rules. Quotient checks every quote against them automatically.</p>
              {resolved.length === 0 ? <p className="mt-3 text-sm text-slate-600">Resolve the decisions above to fill this list.</p> : (
                <ul className="mt-3 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
                  {resolved.map(k => {
                    const raw = corrections[k]?.raw ?? toRaw(k, values[k]);
                    const calc = response?.calculation;
                    const showCalc = k === "maxTotalPaise" && provenance(k) === "derived" && calc && typeof values.quantity === "number";
                    return (
                      <li key={k} className={cx("grid gap-2 px-4 py-3 sm:grid-cols-[12rem_1fr]", active === k && "bg-accent-50")} onFocus={() => setActive(k)} onMouseEnter={() => setActive(k)}>
                        <div>
                          <label id={`field-${k}-label`} htmlFor={`field-${k}`} className="text-sm font-medium text-slate-800">{LABELS[k]}</label>
                          <div className="mt-1"><Tag p={provenance(k)} /></div>
                        </div>
                        <div className="min-w-0">
                          <Control k={k} id={`field-${k}`} raw={raw} onChange={v => setRaw(k, v)} invalid={!valid(k, fromRaw(k, raw))} />
                          {k === "itemDescription" && <p className="mt-1 text-xs text-slate-600">Suppliers must confirm they supply exactly this. Add model, size, brand or “or equivalent” here.</p>}
                          {showCalc && <p className="num mt-1 text-sm text-slate-800">{values.quantity as number} × {formatINR(calc.unitPaise)} = <b>{formatINR(values.maxTotalPaise as number)}</b></p>}
                          {k === "maxTotalPaise" && valid(k, values[k]) && <p className="num mt-1 text-xs text-slate-600">Quotes at or below {formatINR(values[k] as number)}, including tax and delivery, pass this rule.</p>}
                          {review[k].sources.length > 0 && provenance(k) !== "buyer_edit" && <p className="mt-1 truncate text-xs text-slate-600">Source: {review[k].sources.map(s => `“${s.quote}”`).join(" + ")}</p>}
                          {provenance(k) === "org_default" && <p className="mt-1 text-xs text-slate-600">Not in your text. You accepted your organisation’s default.</p>}
                          {proposals[k] !== undefined && (
                            <p className="mt-2 flex flex-wrap items-center gap-2 rounded-md bg-slate-100 px-2 py-1.5 text-xs text-slate-800">
                              New reading proposes <b className="num">{display(k, proposals[k])}</b>.
                              <button type="button" className="font-semibold underline" onClick={() => { setCorrections(c => { const n = { ...c }; delete n[k]; return n; }); setProposals(p => { const n = { ...p }; delete n[k]; return n; }); }}>Use it</button>
                              <button type="button" className="underline" onClick={() => setProposals(p => { const n = { ...p }; delete n[k]; return n; })}>Keep mine</button>
                            </p>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            {(terms.length > 0 || !!response?.specifications?.length) && (
              <section aria-labelledby="recorded">
                <h2 id="recorded" className="font-display text-xl font-semibold">Recorded, not checked automatically</h2>
                <p className="mt-1 text-sm text-slate-600">Shown while you review only. These are not saved with the request, not shown to suppliers and not checked. Put anything suppliers must meet into the rules above or the item specification.</p>
                <ul className="mt-3 space-y-2 text-sm">
                  {response?.specifications?.map(s => <li key={s.name + s.value} className="rounded-md border border-slate-200 bg-white px-3 py-2"><span className="text-slate-600">Suggested detail · </span>{s.name}: {s.value}</li>)}
                  {terms.map((t, i) => (
                    <li key={i} className="rounded-md border border-slate-200 bg-white px-3 py-2">
                      {t.kind === "instruction_ignored"
                        ? <>Instruction ignored: “{t.evidence}”. Text in a request cannot change rules, choose a supplier or approve an order.</>
                        : <><span className="text-slate-600">{termLabel(t)} · </span>“{t.evidence}”</>}
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <section aria-labelledby="confirm" className="border-t border-slate-900 pt-6">
              <h2 id="confirm" className="sr-only">Confirm</h2>
              <label className="mb-4 block max-w-md"><span className="mb-1 block text-sm font-medium text-slate-800">Request title</span><input className={inputCls} value={title} onChange={e => setTitle(e.target.value)} maxLength={120} placeholder={check.success ? `${check.data.quantity} × ${check.data.itemDescription}`.slice(0, 60) : "e.g. Laptops for the Pune team"} /></label>
              <label className={cx("flex items-start gap-3 text-sm", !ready && "text-slate-500")}>
                <input type="checkbox" className="mt-0.5 h-4 w-4 accent-slate-900" checked={confirmed} disabled={!ready} onChange={e => setConfirmedFor(e.target.checked ? fingerprint : null)} />
                <span>I confirm these rules. When bidding opens they are frozen, and every supplier sees the same rules and deadline.</span>
              </label>
              {!ready && <p className="mt-2 text-sm text-amber-900">{stale ? "Read the changed text again before confirming." : open.length ? `Resolve ${open.length} item${open.length === 1 ? "" : "s"} marked above before confirming.` : "Complete every rule before confirming."}</p>}
              {read && confirmedFor && !confirmed && ready && <p className="mt-2 text-sm text-amber-900">Something changed after you confirmed. Check the rules and confirm again.</p>}
              <div className="mt-4">
                {error && read && <div className="mb-3"><ErrorBanner error={error} /></div>}
                {sample
                  ? <p className="text-sm text-slate-700">This is a sample and is not saved. <Link href="/sign-up" className="font-semibold text-slate-900 underline underline-offset-2">Create an account</Link> to send a real request to suppliers you choose.</p>
                  : <Button onClick={save} disabled={!ready || !confirmed || saving}>{saving ? "Saving…" : "Save confirmed request"}</Button>}
              </div>
            </section>
          </div>
        )}
        </fieldset>
      </section>
    </div>
  );
}

function termLabel(t: CommercialTerm): string {
  switch (t.kind) {
    case "tax_basis": return "Tax basis";
    case "invoice_optional": return "Invoice preference";
    case "invite_count": return "Suppliers to invite";
    case "quote_deadline": return "Quote deadline (set when you open bidding)";
    case "delivery_anchor": return "Delivery timing";
    case "payment_terms": return "Payment terms";
    case "multi_item": return "More than one item";
    default: return t.term && t.term !== t.evidence ? t.term : "Other term";
  }
}
