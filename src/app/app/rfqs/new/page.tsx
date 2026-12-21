"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useSession } from "@/components/app-shell";
import { RequestReview } from "@/components/request-review";
import { api, handleAuthError } from "@/lib/api-client";
import type { Policy } from "@/lib/contract";

const EXAMPLES: { label: string; text: string }[] = [
  { label: "Laptops · Bengaluru", text: "We need 50 laptops, 15-inch, 24 GB RAM and 512 GB SSD, delivered to Bengaluru by 29 January 2027. Maximum ₹60 lakh including taxes and delivery. Manufacturer warranty and GST invoice required, no more than 30% advance. We need three eligible quotes." },
  { label: "Office chairs · Pune", text: "We need 120 ergonomic office chairs for our Pune office, delivered by 20 January 2027. Budget ₹9,500 per chair including GST and delivery. Manufacturer warranty and GST invoice required, maximum 20% advance. At least three eligible quotes." },
  { label: "Safety helmets · Gurugram", text: "Require 800 industrial safety helmets for our Gurugram plant by 15 January 2027. Budget ₹350 per helmet all-inclusive, 10% advance maximum, GST invoice and manufacturer warranty required. Minimum two eligible quotes." },
];

export default function NewRequest() {
  const router = useRouter();
  const { can, me, active } = useSession();
  // Defaults are tagged with the organisation they came from; a late answer for another org is never used.
  const [defaults, setDefaults] = useState<{ orgId: string; values: Partial<Policy> } | null>(null);
  useEffect(() => {
    if (!can("rfq.write")) { router.replace("/app/rfqs"); return; }
    let live = true;
    const orgId = active.orgId;
    api.orgPolicy().then(({ financeApprovalRequired: _, ...d }) => { if (live) setDefaults({ orgId, values: d }); }).catch(() => { if (live) setDefaults(null); });
    return () => { live = false; };
  }, [can, router, active.orgId]);

  return (
    <>
      <h1 className="font-display text-3xl font-semibold tracking-tight">New request</h1>
      {process.env.NEXT_PUBLIC_QUOTIENT_ENV !== "production" && process.env.NEXT_PUBLIC_QUOTIENT_AI_PROCESSING === "synthetic" && (
        <p role="note" className="mt-3 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950">Test environment: enter synthetic data only. Requests on this site are sent to OpenAI for reading. Do not paste real supplier, customer or personal information.</p>
      )}
      <p className="mb-8 mt-1 text-sm text-slate-600">Describe the purchase. Quotient proposes the rules and shows where each came from; you confirm them before any supplier is invited.</p>
      <RequestReview
        key={`${me.user.id}:${active.orgId}`}
        draftKey={`quotient:draft:new-request:${me.user.id}:${active.orgId}`}
        parse={async text => { try { return await api.parse(text); } catch (e) { if (handleAuthError(e)) throw new Error("Your session ended. Sign in again."); throw e; } }}
        defaults={defaults?.orgId === active.orgId ? defaults.values : null}
        examples={EXAMPLES}
        onSave={async input => { const { id } = await api.createRfq(input); router.push(`/app/rfqs/${id}`); }}
      />
    </>
  );
}
