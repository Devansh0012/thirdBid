"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { useSession } from "@/components/app-shell";
import { Button, Card, EligibilityBadge, ErrorBanner, FindingsList, Stat, cx, inputCls } from "@/components/ui";
import { api, ApiRequestError, handleAuthError } from "@/lib/api-client";
import { InsightsCard } from "@/components/ai";
import type { Approval, BuyerRfqViewV2, RfqInsights } from "@/lib/contract";
import { formatDate, formatINR, formatIST, formatLakh } from "@/lib/format";

export default function ApprovalDetail() {
  const { id } = useParams<{ id: string }>();
  const { me, can } = useSession();
  const [approval, setApproval] = useState<Approval | null>(null);
  const [rfq, setRfq] = useState<BuyerRfqViewV2 | null>(null);
  const [insights, setInsights] = useState<RfqInsights | null>(null);
  const [comment, setComment] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"APPROVE" | "REJECT" | null>(null);

  const load = useCallback(async () => {
    try {
      const all = await api.approvals();
      const a = all.find((x) => x.id === id) ?? null;
      setApproval(a);
      if (!a) { setError("Approval not found in this organization."); return; }
      setRfq(await api.getRfq(a.rfqId));
      api.insights(a.rfqId).then(setInsights).catch(() => {});
    } catch (e) { if (!handleAuthError(e)) setError((e as Error).message); }
  }, [id]);
  useEffect(() => { load(); }, [load]);

  async function decide(decision: "APPROVE" | "REJECT") {
    if (decision === "REJECT" && !comment.trim()) { setError("Add a comment explaining the rejection."); return; }
    setBusy(decision); setError(null);
    try { await api.decide(id, decision, comment.trim() || undefined); await load(); }
    catch (e) {
      if (handleAuthError(e)) return;
      setError(e instanceof ApiRequestError && e.code === "SELF_APPROVAL" ? "You recommended this supplier, so another approver must decide (separation of duties)." : (e as Error).message);
    } finally { setBusy(null); }
  }

  const own = approval?.requestedBy.userId === me.user.id;
  const result = rfq?.results?.find((r) => r.latest?.id === approval?.bidVersionId);
  const version = result?.versions.find((v) => v.id === approval?.bidVersionId);
  const others = rfq?.results?.filter((r) => r !== result && r.latest) ?? [];

  return (
    <div className="space-y-6">
      <Link href="/app/approvals" className="text-sm text-slate-500 hover:text-slate-900">← All approvals</Link>
      <ErrorBanner error={error} />
      {approval && (
        <>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Approval request</p>
              <h1 className="text-2xl font-bold tracking-tight">{approval.rfqTitle}</h1>
              <p className="text-sm text-slate-600">Recommended by {approval.requestedBy.email} · {formatIST(approval.requestedAt)}</p>
            </div>
            <span className={cx("self-start rounded-full px-3 py-1 text-xs font-semibold", approval.status === "PENDING" ? "bg-amber-100 text-amber-800" : approval.status === "APPROVED" ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-800")}>{approval.status}</span>
          </div>
          <div className="grid gap-6 lg:grid-cols-3">
            <div className="space-y-6 lg:col-span-2">
              <Card title={`${approval.supplierName} · revision ${approval.revision}`} action={version && <EligibilityBadge e={version.eligibility} />}>
                <div className="grid gap-3 sm:grid-cols-3">
                  <Stat label="Order total" value={formatLakh(approval.totalPaise)} sub={formatINR(approval.totalPaise)} />
                  <Stat label="Upfront" value={formatLakh(approval.advancePaise)} sub={`${approval.advancePercent}% advance`} />
                  <Stat label="Arrival" value={version ? formatDate(version.fields.arrivalDate) : rfq ? "—" : "…"} sub={rfq ? `required by ${formatDate(rfq.policy.deliverByDate)}` : undefined} />
                </div>
                {approval.note && <p className="mt-4 rounded-xl bg-slate-50 p-3 text-sm text-slate-700">“{approval.note}”: {approval.requestedBy.email}</p>}
                {!rfq && <div className="mt-4 space-y-2" aria-label="Loading quote details">{[0, 1, 2].map((i) => <div key={i} className="h-10 animate-pulse rounded-xl bg-slate-100" />)}</div>}
                {version && <div className="mt-4"><FindingsList findings={version.findings} compact /></div>}
                {result && result.versions.length > 1 && <p className="mt-3 text-xs text-slate-500">This supplier revised its quote {result.versions.length - 1} time(s). <Link href={`/app/rfqs/${approval.rfqId}`} className="font-medium text-indigo-600 hover:underline">See full history</Link></p>}
              </Card>
              {insights && <InsightsCard insights={insights} />}
              {others.length > 0 && (
                <Card title="Other quotes in this round">
                  <ul className="divide-y divide-slate-100 text-sm">
                    {others.map((r) => <li key={r.supplierId} className="flex items-center justify-between gap-2 py-2"><span>{r.name}</span><span className="flex items-center gap-2">{formatLakh(r.latest!.totalPaise)} <EligibilityBadge e={r.latest!.eligibility} /></span></li>)}
                  </ul>
                </Card>
              )}
            </div>
            <Card title="Decision">
              {approval.status !== "PENDING" ? (
                <div className="space-y-2 text-sm">
                  <p>{approval.status === "APPROVED" ? "Approved" : "Rejected"} by <b>{approval.decidedBy?.email}</b></p>
                  <p className="text-slate-500">{formatIST(approval.decidedAt)}</p>
                  {approval.comment && <p className="rounded-xl bg-slate-50 p-3">“{approval.comment}”</p>}
                  {approval.orderPoNumber && <p>Purchase order <Link href="/app/orders" className="font-mono font-semibold text-indigo-700 hover:underline">{approval.orderPoNumber}</Link></p>}
                </div>
              ) : !can("approval.decide") ? (
                <p className="text-sm text-slate-600">Only a finance approver or administrator can decide.</p>
              ) : own ? (
                <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">You recommended this supplier. Separation of duties requires another approver.</p>
              ) : (
                <div className="space-y-3">
                  <textarea className={inputCls} rows={3} placeholder="Comment (required to reject)" value={comment} onChange={(e) => setComment(e.target.value)} maxLength={500} />
                  <Button className="w-full" onClick={() => decide("APPROVE")} disabled={!!busy}>{busy === "APPROVE" ? "Approving…" : "Approve and issue PO"}</Button>
                  <Button className="w-full" variant="secondary" onClick={() => decide("REJECT")} disabled={!!busy}>{busy === "REJECT" ? "Rejecting…" : "Reject"}</Button>
                  <p className="text-xs text-slate-500">Approval re-checks the quote against the frozen rules and issues exactly one sandbox PO.</p>
                </div>
              )}
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
