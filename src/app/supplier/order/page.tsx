"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { PoDocumentView } from "@/components/po";
import { Button, Card, ErrorBanner, Shell } from "@/components/ui";
import { api } from "@/lib/api-client";
import type { PurchaseOrderDocument } from "@/lib/contract";

export default function SupplierOrderPage() {
  const [doc, setDoc] = useState<PurchaseOrderDocument | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { api.supplierOrderDocument().then(setDoc).catch((e) => setError((e as Error).message)); }, []);
  return (
    <Shell role="supplier">
      <div className="no-print mb-4 flex items-center justify-between gap-3">
        <Link href="/supplier" className="text-sm text-slate-500 hover:text-slate-900">← Back to my quotation</Link>
        {doc && <Button onClick={() => window.print()}>Print / Save as PDF</Button>}
      </div>
      <ErrorBanner error={error} />
      {!doc && !error && <Card><p className="text-sm text-slate-500">Loading purchase order…</p></Card>}
      {doc && <PoDocumentView doc={doc} />}
    </Shell>
  );
}
