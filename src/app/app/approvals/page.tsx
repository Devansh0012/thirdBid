"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Card, ErrorBanner, cx } from "@/components/ui";
import { api, handleAuthError } from "@/lib/api-client";
import type { Approval, ApprovalStatus } from "@/lib/contract";
import { formatINR, formatIST } from "@/lib/format";

const TABS: (ApprovalStatus | "ALL")[] = ["PENDING", "CLARIFICATION_REQUESTED", "APPROVED", "REJECTED", "ALL"];
const STATUS_STYLE: Record<ApprovalStatus, string> = { PENDING: "bg-amber-100 text-amber-800", APPROVED: "bg-emerald-100 text-emerald-800", REJECTED: "bg-rose-100 text-rose-800", CLARIFICATION_REQUESTED: "bg-sky-100 text-sky-800" };

export default function ApprovalsPage() {
  const [tab, setTab] = useState<(typeof TABS)[number]>("PENDING");
  const [items, setItems] = useState<Approval[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => api.approvals(tab === "ALL" ? undefined : tab).then(setItems).catch((e) => { if (!handleAuthError(e)) setError((e as Error).message); }), [tab]);
  useEffect(() => { setItems(null); load(); const t = setInterval(load, 5000); return () => clearInterval(t); }, [load]);
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Finance approvals</h1>
        <p className="text-sm text-slate-600">Every purchase order needs a finance decision. The person who recommended a supplier cannot approve it.</p>
      </div>
      <div className="flex gap-1 overflow-x-auto rounded-xl bg-slate-100 p-1 text-sm">
        {TABS.map((t) => <button key={t} onClick={() => setTab(t)} className={cx("rounded-lg px-3 py-1.5 font-medium", tab === t ? "bg-white shadow-sm" : "text-slate-600")}>{t === "ALL" ? "All" : t === "CLARIFICATION_REQUESTED" ? "Clarification" : t[0] + t.slice(1).toLowerCase()}</button>)}
      </div>
      <ErrorBanner error={error} />
      <Card>
        {items === null && <p className="text-sm text-slate-500">Loading…</p>}
        {items?.length === 0 && <p className="py-8 text-center text-sm text-slate-500">No {tab === "ALL" ? "" : tab.toLowerCase()} approvals.</p>}
        <ul className="divide-y divide-slate-100">
          {items?.map((a) => (
            <li key={a.id}>
              <Link href={`/app/approvals/${a.id}`} className="-mx-2 flex flex-col gap-1 rounded-xl px-2 py-3 hover:bg-slate-50 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="truncate font-medium">{a.rfqTitle}</p>
                  <p className="text-xs text-slate-500">{a.supplierName} · rev {a.revision} · {formatINR(a.totalPaise)} · {a.advancePercent}% advance · requested by {a.requestedBy.email} · {formatIST(a.requestedAt)}</p>
                </div>
                <span className={cx("self-start rounded-full px-2.5 py-1 text-xs font-semibold sm:self-center", STATUS_STYLE[a.status])}>{a.status}</span>
              </Link>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
