"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useSession } from "@/components/app-shell";
import { Button, Card, ErrorBanner, Field, inputCls } from "@/components/ui";
import { api, handleAuthError } from "@/lib/api-client";
import type { OrgPolicyDefaults } from "@/lib/contract";
import { formatINR, rupeesInputToPaise } from "@/lib/format";

export default function PolicyPage() {
  const router = useRouter();
  const { can } = useSession();
  const [p, setP] = useState<OrgPolicyDefaults | null>(null);
  const [budget, setBudget] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    if (!can("policy.manage")) { router.replace("/app"); return; }
    api.orgPolicy().then((x) => { setP(x); setBudget(x.maxTotalPaise ? String(x.maxTotalPaise / 100) : ""); }).catch((e) => { if (!handleAuthError(e)) setError((e as Error).message); });
  }, [can, router]);
  if (!p) return <ErrorBanner error={error} />;
  const num = (v: string) => (v === "" ? undefined : Number(v));
  const set = (patch: Partial<OrgPolicyDefaults>) => { setP({ ...p, ...patch }); setSaved(false); };

  async function save() {
    if (!p) return;
    setError(null);
    try {
      const maxTotalPaise = budget ? rupeesInputToPaise(budget) ?? undefined : undefined;
      setP(await api.saveOrgPolicy({ ...p, maxTotalPaise, financeApprovalRequired: true }));
      setSaved(true);
    } catch (e) { if (!handleAuthError(e)) setError((e as Error).message); }
  }

  return (
    <div className="max-w-2xl space-y-6">
      <div><h1 className="text-2xl font-bold tracking-tight">Policy defaults</h1><p className="text-sm text-slate-600">Used to fill gaps when a request is created. Each request still freezes its own confirmed rules when bidding opens.</p></div>
      <Card>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Default delivery city"><input className={inputCls} value={p.deliveryCity ?? ""} onChange={(e) => set({ deliveryCity: e.target.value || undefined })} /></Field>
          <Field label="Default budget cap (₹)" hint={budget && rupeesInputToPaise(budget) ? formatINR(rupeesInputToPaise(budget)!) : undefined}><input inputMode="decimal" className={inputCls} value={budget} onChange={(e) => { setBudget(e.target.value); setSaved(false); }} /></Field>
          <Field label="Maximum advance (%)"><input inputMode="numeric" className={inputCls} value={p.maxAdvancePercent ?? ""} onChange={(e) => set({ maxAdvancePercent: num(e.target.value) })} /></Field>
          <Field label="Minimum eligible suppliers"><input inputMode="numeric" className={inputCls} value={p.minEligibleSuppliers ?? ""} onChange={(e) => set({ minEligibleSuppliers: num(e.target.value) })} /></Field>
        </div>
        <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:gap-6">
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-indigo-600" checked={!!p.requireWarranty} onChange={(e) => set({ requireWarranty: e.target.checked })} /> Require manufacturer warranty</label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-indigo-600" checked={!!p.requireGstInvoice} onChange={(e) => set({ requireGstInvoice: e.target.checked })} /> Require GST invoice</label>
        </div>
        <p className="mt-4 rounded-xl bg-slate-50 p-3 text-sm text-slate-700">🔒 Finance approval is required for every purchase order and cannot be turned off.</p>
        <div className="mt-4"><ErrorBanner error={error} /></div>
        <div className="mt-4 flex items-center gap-3"><Button onClick={save}>Save defaults</Button>{saved && <span className="text-sm text-emerald-700">Saved</span>}</div>
      </Card>
    </div>
  );
}
