"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ROLE_LABEL, useSession } from "@/components/app-shell";
import { Card, ErrorBanner, StateBadge, cx } from "@/components/ui";
import { api, handleAuthError } from "@/lib/api-client";
import type { DashboardResponse, RfqState } from "@/lib/contract";
import { formatINR, formatIST, formatLakh } from "@/lib/format";

const STATE_COLOR: Record<RfqState, string> = { DRAFT: "bg-slate-300", OPEN: "bg-emerald-500", CLOSED: "bg-amber-400", ORDERED: "bg-slate-900" };
const STATE_LABEL: Record<RfqState, string> = { DRAFT: "Draft", OPEN: "Open for bids", CLOSED: "Closed / in review", ORDERED: "Ordered" };

function Metric({ label, value, sub, tone, href }: { label: string; value: React.ReactNode; sub?: React.ReactNode; tone?: "warn" | "ok"; href?: string }) {
  const body = (
    <div className={cx("h-full rounded-xl border border-slate-200/80 bg-white px-4 py-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition", href && "hover:border-slate-300")}>
      <p className="text-[12px] font-medium text-slate-500">{label}</p>
      <p className={cx("tabular mt-1.5 text-[26px] font-semibold leading-none tracking-tight", tone === "warn" ? "text-amber-600" : "text-slate-900")}>{value}</p>
      {sub && <p className="mt-1.5 text-xs text-slate-500">{sub}</p>}
    </div>
  );
  return href ? <Link href={href} className="block">{body}</Link> : body;
}

function Skeleton() {
  return <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">{Array.from({ length: 5 }).map((_, i) => <div key={i} className="h-[92px] animate-pulse rounded-xl bg-slate-100" />)}</div>;
}

export default function Dashboard() {
  const { me, active, can } = useSession();
  const [d, setD] = useState<DashboardResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => api.dashboard().then((x) => { setD(x); setError(null); }).catch((e) => { if (!handleAuthError(e)) setError((e as Error).message); }), []);
  useEffect(() => { load(); const t = setInterval(load, 5000); return () => clearInterval(t); }, [load]);

  const first = (me.user.fullName ?? me.user.email).split(/[ @]/)[0];
  const breakdown = d?.statusBreakdown ?? (d ? { DRAFT: d.counts.draft, OPEN: d.counts.open, CLOSED: d.counts.closed, ORDERED: d.counts.ordered } : null);
  const totalReq = breakdown ? Object.values(breakdown).reduce((a, b) => a + b, 0) : 0;
  const rr = d?.responseRate;
  const rate = rr && rr.invited ? Math.round((rr.responded / rr.invited) * 100) : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight">Good to see you, {first}</h1>
          <p className="text-sm text-slate-500">{active.orgName} · {ROLE_LABEL[active.role]} · figures update every few seconds</p>
        </div>
        {can("rfq.write") && <Link href="/app/rfqs/new" className="inline-flex h-9 items-center justify-center rounded-lg bg-slate-900 px-3.5 text-sm font-medium text-white shadow-sm hover:bg-slate-800">New request</Link>}
      </div>
      <ErrorBanner error={error} />
      {!d && !error && <Skeleton />}
      {d && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <Metric label="Active requests" value={d.counts.open + d.counts.draft} sub={`${d.counts.open} open for bids · ${d.counts.draft} draft`} href="/app/rfqs" />
            <Metric label="Approved value" value={d.approvedValuePaise != null ? formatLakh(d.approvedValuePaise) : formatLakh(d.spend.orderedTotalPaise)} sub={`${d.spend.orderedCount} purchase orders`} href="/app/orders" />
            <Metric label="Pending approvals" value={d.counts.pendingApprovals} sub="awaiting finance" tone={d.counts.pendingApprovals ? "warn" : undefined} href="/app/approvals" />
            <Metric label="Supplier response rate" value={rate != null ? `${rate}%` : "—"} sub={rr ? `${rr.responded} of ${rr.invited} invited (closed rounds)` : "available after rounds close"} />
            <Metric label="Policy violations" value={d.policyViolations ?? d.policy.ineligibleQuotes} sub={`${d.policy.revisionsAfterFinding} fixed by supplier revision`} tone={(d.policyViolations ?? d.policy.ineligibleQuotes) ? "warn" : undefined} />
          </div>

          <div className="grid gap-6 lg:grid-cols-5">
            <div className="space-y-6 lg:col-span-3">
              <Card title="Procurement pipeline">
                {totalReq === 0 ? <p className="text-sm text-slate-500">No requests yet. Create your first request to see the pipeline.</p> : (
                  <>
                    <div className="flex h-3 overflow-hidden rounded-full bg-slate-100" role="img" aria-label="Requests by status">
                      {(Object.keys(STATE_LABEL) as RfqState[]).map((k) => breakdown![k] ? <div key={k} className={STATE_COLOR[k]} style={{ width: `${(breakdown![k] / totalReq) * 100}%` }} title={`${STATE_LABEL[k]}: ${breakdown![k]}`} /> : null)}
                    </div>
                    <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                      {(Object.keys(STATE_LABEL) as RfqState[]).map((k) => (
                        <div key={k}><dt className="flex items-center gap-1.5 text-xs text-slate-500"><span className={cx("h-2 w-2 rounded-full", STATE_COLOR[k])} />{STATE_LABEL[k]}</dt><dd className="tabular mt-0.5 text-lg font-semibold">{breakdown![k]}</dd></div>
                      ))}
                    </dl>
                  </>
                )}
              </Card>
              <Card title="Recent requests" action={<Link href="/app/rfqs" className="text-sm font-medium text-slate-600 hover:text-slate-900">View all →</Link>}>
                {!d.recentRfqs.length && <p className="text-sm text-slate-500">No requests yet.</p>}
                <ul className="-mx-2 divide-y divide-slate-100">
                  {d.recentRfqs.map((r) => (
                    <li key={r.id}>
                      <Link href={`/app/rfqs/${r.id}`} className="flex items-center justify-between gap-3 rounded-lg px-2 py-2.5 hover:bg-slate-50">
                        <div className="min-w-0"><p className="truncate text-sm font-medium">{r.title}</p><p className="text-xs text-slate-500">{r.closesAt ? `Closes ${formatIST(r.closesAt)}` : `Created ${formatIST(r.createdAt)}`}</p></div>
                        <StateBadge state={r.state} />
                      </Link>
                    </li>
                  ))}
                </ul>
              </Card>
            </div>
            <div className="space-y-6 lg:col-span-2">
              <Card title="Awaiting finance" action={<Link href="/app/approvals" className="text-sm font-medium text-slate-600 hover:text-slate-900">Approvals →</Link>}>
                {!d.pendingApprovals.length && <p className="text-sm text-slate-500">Nothing is waiting for approval.</p>}
                <ul className="space-y-2">
                  {d.pendingApprovals.map((a) => (
                    <li key={a.id}><Link href={`/app/approvals/${a.id}`} className="block rounded-lg border border-slate-200 p-3 hover:border-slate-300">
                      <p className="truncate text-sm font-medium">{a.rfqTitle}</p>
                      <p className="tabular text-xs text-slate-500">{a.supplierName} · {formatINR(a.totalPaise)} · by {a.requestedBy.email}</p>
                    </Link></li>
                  ))}
                </ul>
              </Card>
              <Card title="Recent activity">
                {!d.recentActivity && <p className="text-sm text-slate-500">Activity feed unavailable.</p>}
                {d.recentActivity?.length === 0 && <p className="text-sm text-slate-500">No activity yet.</p>}
                <ol className="space-y-3">
                  {d.recentActivity?.slice(0, 8).map((a) => (
                    <li key={a.id} className="flex gap-3 text-sm">
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-slate-400" />
                      <div className="min-w-0">
                        <p className="text-slate-800">{a.href ? <Link href={a.href} className="hover:underline">{a.action.replace(/_/g, " ").toLowerCase()}</Link> : a.action.replace(/_/g, " ").toLowerCase()} <span className="text-slate-500">· {a.entity}</span></p>
                        <p className="text-xs text-slate-500">{a.actor} · {formatIST(a.createdAt)}</p>
                      </div>
                    </li>
                  ))}
                </ol>
              </Card>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
