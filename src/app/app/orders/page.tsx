"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Card, ErrorBanner, cx } from "@/components/ui";
import { api, handleAuthError } from "@/lib/api-client";
import type { PurchaseOrderV2 } from "@/lib/contract";
import { formatINR, formatIST, formatLakh } from "@/lib/format";

export default function OrdersPage() {
  const [orders, setOrders] = useState<PurchaseOrderV2[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => api.orders().then(setOrders).catch((e) => { if (!handleAuthError(e)) setError((e as Error).message); }), []);
  useEffect(() => { load(); const t = setInterval(load, 5000); return () => clearInterval(t); }, [load]);
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Purchase orders</h1>
        <p className="text-sm text-slate-600">Sandbox orders issued after finance approval. No money moves.</p>
      </div>
      <ErrorBanner error={error} />
      <Card>
        {orders === null && <p className="text-sm text-slate-500">Loading…</p>}
        {orders?.length === 0 && <p className="py-8 text-center text-sm text-slate-500">No purchase orders yet. Orders appear here once finance approves a recommendation.</p>}
        {!!orders?.length && (
          <div className="-mx-2 overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-2 py-2">PO</th><th className="px-2 py-2">Supplier</th><th className="px-2 py-2 text-right">Total</th><th className="px-2 py-2 text-right">Upfront</th><th className="px-2 py-2">Approved</th><th className="px-2 py-2">Status</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {orders.map((o) => (
                  <tr key={o.poNumber} className="hover:bg-slate-50">
                    <td className="px-2 py-2.5"><Link href={`/app/orders/${encodeURIComponent(o.poNumber)}`} className="font-mono font-semibold text-slate-900 hover:underline">{o.poNumber}</Link></td>
                    <td className="px-2 py-2.5">{o.supplierName}<span className="block text-xs text-slate-500">revision {o.revision}</span></td>
                    <td className="px-2 py-2.5 text-right tabular-nums">{formatLakh(o.totalPaise)}<span className="block text-xs text-slate-500">{formatINR(o.totalPaise)}</span></td>
                    <td className="px-2 py-2.5 text-right tabular-nums">{formatLakh(o.advancePaise)}<span className="block text-xs text-slate-500">{o.advancePercent}%</span></td>
                    <td className="px-2 py-2.5 text-xs">{formatIST(o.approvedAt)}</td>
                    <td className="px-2 py-2.5"><span className={cx("rounded-full px-2 py-0.5 text-xs font-semibold", o.status === "ACKNOWLEDGED" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800")}>{o.status === "ACKNOWLEDGED" ? `Acknowledged ${formatIST(o.acknowledgedAt)}` : "Awaiting supplier"}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
