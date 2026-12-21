"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ROLE_LABEL, useSession } from "@/components/app-shell";
import { Card, ErrorBanner, StateBadge, cx } from "@/components/ui";
import { api, handleAuthError } from "@/lib/api-client";
import type { DashboardAction, DashboardResponse, HoldReason } from "@/lib/contract";
import { formatIST, formatLakh } from "@/lib/format";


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
  return <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{Array.from({ length: 4 }).map((_, i) => <div key={i} className="h-[92px] animate-pulse rounded-xl bg-slate-100" />)}</div>;
}

type Action = DashboardAction;
const HOLD_TEXT: Record<HoldReason, string> = {
  INSUFFICIENT_ELIGIBLE: "Not enough eligible quotes",
  TIE_FOR_LOWEST: "Two eligible quotes tie for lowest total",
  NO_BIDS: "No quotes received",
};
function describe(a: Action): { what: string; why?: string; cta: string; href: string } {
  const href = a.kind === "DECIDE_APPROVAL" && a.approvalId ? `/app/approvals/${a.approvalId}` : a.poNumber ? `/app/orders/${encodeURIComponent(a.poNumber)}` : `/app/rfqs/${a.rfqId}`;
  switch (a.kind) {
    case "OPEN_DRAFT": return { what: "Draft: suppliers not invited yet", cta: "Choose suppliers", href };
    case "REVIEW_CLOSED": return { what: "Bidding closed: compare quotes and recommend", cta: "Compare", href };
    case "ON_HOLD": return { what: "On hold", why: [...(a.holdReasons ?? []).map((r: HoldReason) => HOLD_TEXT[r]), a.eligibleCount !== undefined && a.minEligible !== undefined ? `${a.eligibleCount} of ${a.minEligible} eligible quotes needed` : null].filter(Boolean).join(" · "), cta: "See why", href };
    case "AWAITING_APPROVAL": return { what: "Waiting for an approver", cta: "View", href };
    case "DECIDE_APPROVAL": return { what: "Your approval is needed", cta: "Review", href };
    default: return { what: "Order record issued; supplier has not acknowledged", cta: "View order", href };
  }
}

export default function Dashboard() {
  const { me, active, can } = useSession();
  const [d, setD] = useState<DashboardResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [changed, setChanged] = useState<string | null>(null);
  useEffect(() => { setChanged(new URLSearchParams(window.location.search).get("changed")); }, []);
  const load = useCallback(() => api.dashboard().then((x) => { setD(x); setError(null); }).catch((e) => { if (!handleAuthError(e)) setError(`${(e as Error).message} Retrying automatically.`); }), []);
  useEffect(() => { load(); const t = setInterval(load, 5000); return () => clearInterval(t); }, [load]);

  const first = (me.user.fullName ?? me.user.email).split(/[ @]/)[0];
  // Fallback when the server does not send an action list: derive what we can from counts and recent items.
  const actions: Action[] | null = d ? d.actions ?? [
    ...d.pendingApprovals.map((a): Action => ({ rfqId: a.rfqId, rfqTitle: a.rfqTitle, kind: can("approval.decide") ? "DECIDE_APPROVAL" : "AWAITING_APPROVAL", approvalId: a.id, since: a.requestedAt })),
    ...d.recentRfqs.filter(r => r.state === "DRAFT").map((r): Action => ({ rfqId: r.id, rfqTitle: r.title, kind: "OPEN_DRAFT", since: r.createdAt })),
    ...d.recentRfqs.filter(r => r.state === "CLOSED" && !d.pendingApprovals.some(a => a.rfqId === r.id)).map((r): Action => ({ rfqId: r.id, rfqTitle: r.title, kind: "REVIEW_CLOSED", since: r.closesAt ?? r.createdAt })),
  ] : null;
  const open = d?.recentRfqs.filter(r => r.state === "OPEN") ?? [];

  return (
    <div className="space-y-10">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm text-slate-600">{active.orgName} · {ROLE_LABEL[active.role]}</p>
          <h1 className="font-display mt-1 text-3xl font-semibold tracking-tight">What needs your action, {first}</h1>
        </div>
        {can("rfq.write") && <Link href="/app/rfqs/new" className="inline-flex h-10 items-center justify-center rounded-md bg-slate-900 px-4 text-sm font-semibold text-white hover:bg-slate-800">New request</Link>}
      </div>
      {changed && <div role="status" className="rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950">{changed === "org" ? "Your organisation was changed in another tab, so this tab reloaded to show it." : "The signed-in account changed in another tab, so this tab reloaded."} Check anything you were editing.</div>}
      <ErrorBanner error={error} />
      {!d && !error && <Skeleton />}
      {d && actions && (
        <section aria-labelledby="todo">
          <h2 id="todo" className="sr-only">Needs your action</h2>
          {actions.length === 0 ? (
            <div className="rounded-lg border border-slate-200 bg-white p-6">
              <p className="font-semibold">Nothing needs you right now.</p>
              <p className="mt-1 text-sm text-slate-600">{can("rfq.write") ? "Start a request when you next need quotes. Requests that close or wait on you will appear here." : "Approvals assigned to you will appear here."}</p>
            </div>
          ) : (
            <ol className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
              {actions.map((a, i) => { const x = describe(a); return (
                <li key={a.rfqId + a.kind + i} className="flex flex-col gap-2 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{a.rfqTitle}</p>
                    <p className="text-sm text-slate-700">{x.what}{x.why && <span className="text-amber-900"> — {x.why}</span>}</p>
                    <p className="text-xs text-slate-500">Since {formatIST(a.since)}</p>
                  </div>
                  <Link href={x.href} className="inline-flex h-9 shrink-0 items-center justify-center rounded-md border border-slate-300 bg-white px-3 text-sm font-semibold hover:bg-slate-100">{x.cta}</Link>
                </li>
              ); })}
            </ol>
          )}
        </section>
      )}
      {d && (
        <>
          {open.length > 0 && (
            <section aria-labelledby="bidding">
              <h2 id="bidding" className="font-display text-xl font-semibold">Bidding now</h2>
              <p className="mt-1 text-sm text-slate-600">Quotes stay sealed until each deadline. Times are India Standard Time.</p>
              <ul className="mt-3 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
                {open.map(r => <li key={r.id}><Link href={`/app/rfqs/${r.id}`} className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50"><span className="truncate font-medium">{r.title}</span><span className="num shrink-0 text-sm text-slate-700">Closes {formatIST(r.closesAt)}</span></Link></li>)}
              </ul>
            </section>
          )}
          <section aria-labelledby="numbers">
            <h2 id="numbers" className="font-display text-xl font-semibold">This organisation</h2>
            <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Metric label="Requests open or in draft" value={d.counts.open + d.counts.draft} sub={`${d.counts.open} open · ${d.counts.draft} draft`} href="/app/rfqs" />
              <Metric label="Waiting for approval" value={d.counts.pendingApprovals} href="/app/approvals" />
              <Metric label="Approved order records" value={d.approvedValuePaise != null ? formatLakh(d.approvedValuePaise) : formatLakh(d.spend.orderedTotalPaise)} sub={`${d.spend.orderedCount} sandbox orders`} href="/app/orders" />
              <Metric label="Supplier revisions after a finding" value={d.policy.revisionsAfterFinding} sub="closed rounds" />
            </div>
          </section>
          <Card title="Recent requests" action={<Link href="/app/rfqs" className="text-sm font-medium text-slate-700 underline-offset-2 hover:underline">All requests</Link>}>
            {!d.recentRfqs.length && <p className="text-sm text-slate-600">No requests yet.</p>}
            <ul className="-mx-2 divide-y divide-slate-100">
              {d.recentRfqs.map((r) => (
                <li key={r.id}>
                  <Link href={`/app/rfqs/${r.id}`} className="flex items-center justify-between gap-3 rounded-md px-2 py-2.5 hover:bg-slate-50">
                    <div className="min-w-0"><p className="truncate text-sm font-medium">{r.title}</p><p className="text-xs text-slate-500">{r.closesAt ? `Closes ${formatIST(r.closesAt)}` : `Created ${formatIST(r.createdAt)}`}</p></div>
                    <StateBadge state={r.state} />
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        </>
      )}
    </div>
  );
}
