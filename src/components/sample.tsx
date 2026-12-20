"use client";
import { useMemo, useState } from "react";
import type { BidFields, Policy } from "@/lib/contract";
import { formatDate, formatINR } from "@/lib/format";
// The same pure rules engine the server uses for every real quote. Nothing here touches the network.
import { evaluateBid } from "@/server/evaluator";
import { EligibilityBadge, FindingsList, cx } from "./ui";

/** Illustrative scenario only: fictional supplier, fictional request, evaluated in the browser. */
export const SAMPLE_POLICY: Policy = {
  itemDescription: "15-inch laptop, 24 GB RAM, 512 GB SSD",
  quantity: 50,
  deliveryCity: "Bengaluru",
  deliverByDate: "2027-01-29",
  maxTotalPaise: 60_00_000_00,
  maxAdvancePercent: 30,
  requireWarranty: true,
  requireGstInvoice: true,
  minEligibleSuppliers: 3,
};
const FIRST_BID: BidFields = { unitPricePaise: 1_04_000_00, arrivalDate: "2027-01-22", advancePercent: 100, matchesSpecAndQuantity: true, manufacturerWarranty: true, gstInvoice: true };

export function SampleRevision({ layout = "stack" }: { layout?: "stack" | "row" }) {
  const [revisions, setRevisions] = useState<BidFields[]>([FIRST_BID]);
  const [draft, setDraft] = useState("30");
  const current = revisions[revisions.length - 1]!;
  const result = useMemo(() => evaluateBid(SAMPLE_POLICY, current), [current]);
  const deferred = result.totalPaise - result.advancePaise;
  const pct = Number(draft);
  const draftValid = draft !== "" && Number.isInteger(pct) && pct >= 0 && pct <= 100;

  function revise() {
    if (!draftValid || pct === current.advancePercent) return;
    setRevisions(r => [...r, { ...current, advancePercent: pct }]);
  }

  return (
    <div className={cx("grid gap-4", layout === "row" && "lg:grid-cols-[1.4fr_1fr]")}>
      <section aria-labelledby="sample-supplier" className="rounded-xl border border-slate-300 bg-white">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-2.5">
          <h3 id="sample-supplier" className="text-xs font-semibold uppercase tracking-wider text-slate-600">Supplier view · Northwind Devices <span className="font-normal normal-case tracking-normal">(fictional)</span></h3>
          <EligibilityBadge e={result.eligibility} />
        </header>
        <div className="space-y-4 p-4">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-3">
            <div><dt className="text-slate-500">Order price</dt><dd className="num text-lg font-semibold">{formatINR(result.totalPaise)}</dd><dd className="num text-xs text-slate-500">50 × {formatINR(current.unitPricePaise)}</dd></div>
            <div><dt className="text-slate-500">Due upfront</dt><dd className="num text-lg font-semibold">{formatINR(result.advancePaise)}</dd><dd className="num text-xs text-slate-500">{current.advancePercent}% of order</dd></div>
            <div><dt className="text-slate-500">Due on delivery</dt><dd className="num text-lg font-semibold">{formatINR(deferred)}</dd><dd className="text-xs text-slate-500">Buyer allows ≤ {SAMPLE_POLICY.maxAdvancePercent}% upfront</dd></div>
          </dl>
          <FindingsList findings={result.findings.filter(f => f.rule === "ADVANCE" || f.status !== "PASS")} />
          <div className="flex flex-wrap items-end gap-2 rounded-lg bg-slate-100 p-3">
            <label className="text-sm">
              <span className="mb-1 block font-medium text-slate-700">Revise advance (%)</span>
              <input inputMode="numeric" value={draft} onChange={e => setDraft(e.target.value.replace(/[^0-9]/g, "").slice(0, 3))}
                className="num w-24 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm" aria-describedby="sample-revise-hint" />
            </label>
            <button type="button" onClick={revise} disabled={!draftValid || pct === current.advancePercent}
              className="h-9 rounded-md bg-slate-900 px-3.5 text-sm font-semibold text-white disabled:opacity-40">Submit revision {revisions.length + 1}</button>
            {revisions.length > 1 && <button type="button" onClick={() => { setRevisions([FIRST_BID]); setDraft("30"); }} className="h-9 rounded-md px-2 text-sm text-slate-600 underline-offset-2 hover:underline">Start over</button>}
            <p id="sample-revise-hint" className="w-full text-xs text-slate-600">The price stays {formatINR(result.totalPaise)}. Only the payment timing changes.</p>
          </div>
          <ol className="space-y-1 text-xs text-slate-600" aria-label="Revision history">
            {revisions.map((r, i) => {
              const e = evaluateBid(SAMPLE_POLICY, r);
              return <li key={i} className="num flex justify-between gap-2"><span>Revision {i + 1}: {r.advancePercent}% upfront</span><span className={e.eligibility === "ELIGIBLE" ? "text-emerald-800" : "text-rose-700"}>{e.eligibility === "ELIGIBLE" ? "Meets every rule" : "Breaks a rule"}</span></li>;
            })}
          </ol>
        </div>
      </section>
      <section aria-labelledby="sample-buyer" className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 text-sm">
        <h3 id="sample-buyer" className="text-xs font-semibold uppercase tracking-wider text-slate-600">What the buyer sees before close</h3>
        <p className="num mt-3 text-3xl font-semibold">3 <span className="text-base font-normal text-slate-600">of 3 suppliers responded</span></p>
        <p className="mt-2 text-slate-700">Prices, terms and revisions stay sealed until bidding closes. After close the buyer compares eligible quotes and an approver signs off.</p>
        <p className="mt-3 text-xs text-slate-500">Arrive by {formatDate(SAMPLE_POLICY.deliverByDate)} · Budget {formatINR(SAMPLE_POLICY.maxTotalPaise)} all-inclusive</p>
      </section>
    </div>
  );
}
