"use client";
import { RequestReview } from "@/components/request-review";
import { Shell } from "@/components/ui";
import Link from "next/link";
// Runs entirely in this browser with Quotient's rules reader. Nothing is sent to a server or saved.
import { parseRequest } from "@/server/parse";

const SAMPLE = "We need 20 laptops at ₹65k each for our Pune office, delivered by 29 January 2027. Advance up to 20%. GST invoice required. Budget ₹10L, but finance capped it at ₹9L. Invite 5 vendors; we need 3 eligible quotes.";

export default function TryPage() {
  return (
    <Shell role="public" wide right={<Link href="/sign-in" className="font-medium text-slate-900 underline-offset-4 hover:underline">Sign in</Link>}>
      <div className="mb-8 max-w-3xl">
        <p className="text-sm font-medium text-slate-600">Sample request · runs in your browser, nothing is saved or sent</p>
        <h1 className="font-display mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">Review a request before suppliers see it</h1>
        <p className="mt-3 text-slate-700">This sample has a conflicting budget. Read it, resolve the conflict, and edit any value. Change the text to try your own wording. The AI reader is off in the sample; the rules reader handles common phrasings only.</p>
      </div>
      <RequestReview sample initialText={SAMPLE} parse={async text => parseRequest(text)} />
    </Shell>
  );
}
