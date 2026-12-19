import Link from "next/link";
import { Shell } from "@/components/ui";

export default function Home() {
  return (
    <Shell role="public">
      <section className="mx-auto max-w-3xl py-10 text-center sm:py-16">
        <p className="text-sm font-semibold uppercase tracking-widest text-indigo-600">Fair, private quotations</p>
        <h1 className="mt-3 text-4xl font-bold tracking-tight sm:text-5xl">Keep the price. Fix the terms.</h1>
        <p className="mx-auto mt-5 max-w-2xl text-lg text-slate-600">
          ThirdBid collects sealed quotes from invited suppliers, without accounts. It checks each quote against the rules you set, lets suppliers fix a term before the deadline, and recommends the lowest delivered price that meets every rule.
        </p>
        <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
          <Link href="/buyer/new" className="rounded-xl bg-indigo-600 px-6 py-3 font-semibold text-white shadow-sm hover:bg-indigo-700">Start a request</Link>
          <Link href="/buyer" className="rounded-xl border border-slate-300 bg-white px-6 py-3 font-semibold hover:bg-slate-50">Buyer dashboard</Link>
        </div>
      </section>
      <section className="grid gap-4 sm:grid-cols-3">
        {[
          ["1 · Confirm the rules", "Describe what you need in plain words. You check and confirm every field: budget, delivery date, advance limit, warranty, GST invoice."],
          ["2 · Collect sealed quotes", "Each supplier gets its own private link. You see how many have responded, never their prices, until bidding closes."],
          ["3 · Approve one order", "Every supplier is held to the same rules and deadline. You approve one sandbox purchase order, and a repeated approval returns that same order."],
        ].map(([t, d]) => (
          <div key={t} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h3 className="font-semibold">{t}</h3>
            <p className="mt-2 text-sm text-slate-600">{d}</p>
          </div>
        ))}
      </section>
      <p className="mt-10 text-center text-xs text-slate-500">
        Prototype. Sealed bidding is enforced by the application's access checks; it is not cryptographically verifiable. All suppliers, bids and orders are fictional. ThirdBid checks quotation terms only and does not vet suppliers.
      </p>
    </Shell>
  );
}
