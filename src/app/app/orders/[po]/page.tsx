"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useBreadcrumbTitle } from "@/components/app-shell";
import { PoDocumentView, PoStatus } from "@/components/po";
import { Button, Card, ErrorBanner } from "@/components/ui";
import { api, handleAuthError } from "@/lib/api-client";
import type { PurchaseOrderDocument } from "@/lib/contract";

export default function OrderPage() {
  const { po } = useParams<{ po: string }>();
  const [doc, setDoc] = useState<PurchaseOrderDocument | null>(null);
  const [error, setError] = useState<string | null>(null);
  useBreadcrumbTitle(decodeURIComponent(po));
  useEffect(() => {
    const load = () => api.orderDocument(decodeURIComponent(po)).then(setDoc).catch((e) => { if (!handleAuthError(e)) setError((e as Error).message); });
    load(); const t = setInterval(load, 5000); return () => clearInterval(t);
  }, [po]);
  return (
    <div className="space-y-6">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <Link href="/app/orders" className="text-sm text-slate-500 hover:text-slate-900">← Purchase orders</Link>
        {doc && <div className="flex gap-2"><Link href={`/app/rfqs/${doc.order.rfqId}`} className="inline-flex h-9 items-center rounded-lg border border-slate-200 bg-white px-3.5 text-sm font-medium shadow-sm hover:bg-slate-50">View request</Link><Button onClick={() => window.print()}>Print / Save as PDF</Button></div>}
      </div>
      <ErrorBanner error={error} />
      {!doc && !error && <div className="mx-auto h-96 max-w-3xl animate-pulse rounded-xl bg-slate-100" />}
      {doc && (
        <>
          <Card className="no-print" title="Status"><PoStatus doc={doc} /></Card>
          <PoDocumentView doc={doc} />
        </>
      )}
    </div>
  );
}
