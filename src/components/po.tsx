"use client";
import { cx } from "@/components/ui";
import type { PurchaseOrderDocument } from "@/lib/contract";
import { formatDate, formatINR, formatIST } from "@/lib/format";

export function PoStatus({ doc }: { doc: PurchaseOrderDocument }) {
  const o = doc.order;
  const steps = [
    { label: "Recommended", at: doc.approval.requestedAt, by: doc.approval.requestedBy },
    { label: "Finance approved", at: doc.approval.decidedAt, by: doc.approval.decidedBy },
    { label: "PO issued", at: o.approvedAt, by: "ThirdBid" },
    { label: "Supplier acknowledged", at: o.acknowledgedAt, by: o.acknowledgedAt ? doc.supplier.name : null },
  ];
  return (
    <ol className="grid gap-3 sm:grid-cols-4">
      {steps.map((s, i) => (
        <li key={s.label} className="flex gap-2.5 sm:flex-col sm:gap-1.5">
          <span className={cx("grid h-6 w-6 shrink-0 place-items-center rounded-full text-[11px] font-bold", s.at ? "bg-slate-900 text-white" : "border border-dashed border-slate-300 text-slate-400")}>{s.at ? "✓" : i + 1}</span>
          <div><p className={cx("text-sm font-medium", !s.at && "text-slate-400")}>{s.label}</p><p className="text-xs text-slate-500">{s.at ? `${formatIST(s.at)}${s.by ? ` · ${s.by}` : ""}` : "Pending"}</p></div>
        </li>
      ))}
    </ol>
  );
}

export function PoDocumentView({ doc }: { doc: PurchaseOrderDocument }) {
  const o = doc.order, p = doc.policy;
  const balance = o.totalPaise - o.advancePaise;
  return (
    <article className="print-sheet mx-auto max-w-3xl rounded-xl border border-slate-200 bg-white p-6 shadow-sm sm:p-10">
      <header className="flex flex-col gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">Purchase order</p>
          <h1 className="mt-1 font-mono text-2xl font-bold tracking-tight">{o.poNumber}</h1>
          <p className="mt-1 text-sm text-slate-600">Issued {formatIST(o.approvedAt)}</p>
        </div>
        <div className="text-left sm:text-right">
          <p className="text-lg font-semibold">{doc.buyer.orgName}</p>
          <p className="text-sm text-slate-500">Buyer</p>
          <span className={cx("mt-2 inline-flex rounded-md px-2 py-0.5 text-xs font-semibold", o.status === "ACKNOWLEDGED" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800")}>{o.status === "ACKNOWLEDGED" ? "Acknowledged" : "Awaiting acknowledgement"}</span>
        </div>
      </header>
      <section className="grid gap-6 border-b border-slate-200 py-6 sm:grid-cols-2">
        <div><p className="text-xs font-medium uppercase tracking-wide text-slate-500">Supplier</p><p className="mt-1 font-semibold">{doc.supplier.name}</p>{doc.supplier.domain && <p className="text-sm text-slate-600">{doc.supplier.domain}</p>}<p className="mt-1 text-xs text-slate-500">Quotation revision {o.revision}</p></div>
        <div><p className="text-xs font-medium uppercase tracking-wide text-slate-500">Deliver to</p><p className="mt-1 font-semibold">{p.deliveryCity}</p><p className="text-sm text-slate-600">On or before {formatDate(p.deliverByDate)}</p></div>
      </section>
      <section className="py-6">
        <table className="tabular w-full text-sm">
          <thead><tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500"><th className="pb-2 font-medium">Item</th><th className="pb-2 text-right font-medium">Qty</th><th className="pb-2 text-right font-medium">Unit price</th><th className="pb-2 text-right font-medium">Amount</th></tr></thead>
          <tbody><tr className="border-b border-slate-100 align-top"><td className="py-3 pr-3">{doc.item.description}<p className="text-xs text-slate-500">All-inclusive of tax and delivery</p></td><td className="py-3 text-right">{doc.item.quantity}</td><td className="py-3 text-right">{formatINR(doc.item.unitPricePaise)}</td><td className="py-3 text-right font-medium">{formatINR(o.totalPaise)}</td></tr></tbody>
          <tfoot>
            <tr><td colSpan={3} className="pt-3 text-right text-slate-600">Order total</td><td className="pt-3 text-right text-base font-semibold">{formatINR(o.totalPaise)}</td></tr>
            <tr><td colSpan={3} className="pt-1 text-right text-slate-600">Advance ({o.advancePercent}%)</td><td className="pt-1 text-right">{formatINR(o.advancePaise)}</td></tr>
            <tr><td colSpan={3} className="pt-1 text-right text-slate-600">Balance on delivery</td><td className="pt-1 text-right">{formatINR(balance)}</td></tr>
          </tfoot>
        </table>
      </section>
      <section className="grid gap-6 border-t border-slate-200 pt-6 text-sm sm:grid-cols-2">
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Terms</p>
          <ul className="mt-1 space-y-1 text-slate-700">
            <li>Advance capped at {p.maxAdvancePercent}% per buyer policy</li>
            {p.requireWarranty && <li>Manufacturer warranty included (supplier declared)</li>}
            {p.requireGstInvoice && <li>GST invoice to be issued</li>}
          </ul>
        </div>
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Approval</p>
          <p className="mt-1 text-slate-700">Recommended by {doc.approval.requestedBy}</p>
          <p className="text-slate-700">Approved by {doc.approval.decidedBy ?? "—"}{doc.approval.decidedAt ? ` · ${formatIST(doc.approval.decidedAt)}` : ""}</p>
          {doc.approval.comment && <p className="text-slate-500">“{doc.approval.comment}”</p>}
        </div>
      </section>
      <footer className="mt-8 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">Sandbox purchase order generated by ThirdBid. It is not a legal order. No payment or delivery is triggered.</footer>
    </article>
  );
}
