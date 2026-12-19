"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useSession } from "@/components/app-shell";
import { Card, ErrorBanner, StateBadge } from "@/components/ui";
import { api, handleAuthError } from "@/lib/api-client";
import type { RfqSummary } from "@/lib/contract";
import { formatIST } from "@/lib/format";

export default function RfqList() {
  const { can } = useSession();
  const [rfqs, setRfqs] = useState<RfqSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.listRfqs().then(setRfqs).catch((e: Error) => { if (!handleAuthError(e)) setError(e.message); });
  }, []);
  return (
    <>
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Requests for quotation</h1>
          <p className="text-sm text-slate-600">Each round has one set of rules and one deadline for every invited supplier.</p>
        </div>
        {can("rfq.write") && <Link href="/app/rfqs/new" className="rounded-xl bg-indigo-600 px-4 py-2.5 text-center text-sm font-semibold text-white shadow-sm hover:bg-indigo-700">+ New request</Link>}
      </div>
      <ErrorBanner error={error} />
      <Card>
        {rfqs === null && !error && <p className="text-sm text-slate-500">Loading…</p>}
        {rfqs?.length === 0 && (
          <div className="py-10 text-center">
            <p className="font-medium">No requests yet</p>
            <p className="mt-1 text-sm text-slate-500">Start by describing what you need to buy.</p>
          </div>
        )}
        {!!rfqs?.length && (
          <ul className="divide-y divide-slate-100">
            {rfqs.map((r) => (
              <li key={r.id}>
                <Link href={`/app/rfqs/${r.id}`} className="-mx-2 flex flex-col gap-1 rounded-xl px-2 py-3 hover:bg-slate-50 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{r.title}</p>
                    <p className="text-xs text-slate-500">Created {formatIST(r.createdAt)}{r.closesAt && ` · closes ${formatIST(r.closesAt, true)}`}</p>
                  </div>
                  <StateBadge state={r.state} />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
