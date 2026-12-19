"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ROLE_LABEL, useSession } from "@/components/app-shell";
import { Card, ErrorBanner, StateBadge, Stat, cx } from "@/components/ui";
import { api, handleAuthError } from "@/lib/api-client";
import type { DashboardResponse } from "@/lib/contract";
import { formatINR, formatIST, formatLakh } from "@/lib/format";

export default function Dashboard() {
  const { me, active, can } = useSession();
  const [d, setD] = useState<DashboardResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => api.dashboard().then((x) => { setD(x); setError(null); }).catch((e) => { if (!handleAuthError(e)) setError((e as Error).message); }), []);
  useEffect(() => { load(); const t = setInterval(load, 5000); return () => clearInterval(t); }, [load]);

  const first = (me.user.fullName ?? me.user.email).split(/[ @]/)[0];
  const ineligibleRate = d && d.policy.quotesTotal ? Math.round((d.policy.ineligibleQuotes / d.policy.quotesTotal) * 100) : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm text-slate-500">{active.orgName} · {ROLE_LABEL[active.role]}</p>
          <h1 className="text-2xl font-bold tracking-tight">Good to see you, {first}</h1>
        </div>
        {can("rfq.write") && <Link href="/app/rfqs/new" className="rounded-xl bg-indigo-600 px-4 py-2.5 text-center text-sm font-semibold text-white shadow-sm hover:bg-indigo-700">+ New request</Link>}
      </div>
      <ErrorBanner error={error} />
      {!d && !error && <p className="text-sm text-slate-500">Loading…</p>}
      {d && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Open for bids" value={d.counts.open} sub={`${d.counts.draft} draft · ${d.counts.closed} closed`} />
            <Stat label="Pending approvals" value={<span className={cx(d.counts.pendingApprovals > 0 && "text-amber-600")}>{d.counts.pendingApprovals}</span>} sub="awaiting finance" />
            <Stat label="Ordered spend" value={formatLakh(d.spend.orderedTotalPaise)} sub={`${d.spend.orderedCount} sandbox POs · ${formatLakh(d.spend.last30DaysPaise)} last 30 days`} />
            <Stat label="Quotes failing policy" value={`${ineligibleRate}%`} sub={`${d.policy.ineligibleQuotes} of ${d.policy.quotesTotal} · ${d.policy.revisionsAfterFinding} fixed by revision`} />
          </div>
          <div className="grid gap-6 lg:grid-cols-5">
            <Card title="Recent requests" className="lg:col-span-3" action={<Link href="/app/rfqs" className="text-sm font-medium text-indigo-600 hover:underline">View all</Link>}>
              {!d.recentRfqs.length && <p className="text-sm text-slate-500">No requests yet.</p>}
              <ul className="divide-y divide-slate-100">
                {d.recentRfqs.map((r) => (
                  <li key={r.id}>
                    <Link href={`/app/rfqs/${r.id}`} className="-mx-2 flex items-center justify-between gap-3 rounded-xl px-2 py-2.5 hover:bg-slate-50">
                      <div className="min-w-0"><p className="truncate text-sm font-medium">{r.title}</p><p className="text-xs text-slate-500">{r.closesAt ? `Closes ${formatIST(r.closesAt)}` : `Created ${formatIST(r.createdAt)}`}</p></div>
                      <StateBadge state={r.state} />
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
            <div className="space-y-6 lg:col-span-2">
              <Card title="Awaiting finance" action={<Link href="/app/approvals" className="text-sm font-medium text-indigo-600 hover:underline">Approvals</Link>}>
                {!d.pendingApprovals.length && <p className="text-sm text-slate-500">Nothing waiting.</p>}
                <ul className="space-y-2">
                  {d.pendingApprovals.map((a) => (
                    <li key={a.id}><Link href={`/app/approvals/${a.id}`} className="block rounded-xl border border-amber-200 bg-amber-50 p-3 hover:bg-amber-100">
                      <p className="truncate text-sm font-semibold">{a.rfqTitle}</p>
                      <p className="text-xs text-slate-600">{a.supplierName} · {formatINR(a.totalPaise)} · by {a.requestedBy.email}</p>
                    </Link></li>
                  ))}
                </ul>
              </Card>
              <Card title="Recent purchase orders" action={<Link href="/app/orders" className="text-sm font-medium text-indigo-600 hover:underline">Orders</Link>}>
                {!d.recentOrders.length && <p className="text-sm text-slate-500">No orders yet.</p>}
                <ul className="space-y-2">
                  {d.recentOrders.map((o) => (
                    <li key={o.poNumber} className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 p-3">
                      <div className="min-w-0"><p className="font-mono text-sm font-semibold">{o.poNumber}</p><p className="truncate text-xs text-slate-500">{o.supplierName} · {formatLakh(o.totalPaise)}</p></div>
                      <span className={cx("shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold", o.status === "ACKNOWLEDGED" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800")}>{o.status === "ACKNOWLEDGED" ? "Acknowledged" : "Issued"}</span>
                    </li>
                  ))}
                </ul>
              </Card>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
