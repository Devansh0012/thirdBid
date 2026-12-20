import Link from "next/link";
import { SampleRevision } from "./sample";
import { Shell } from "./ui";

const STEPS = [
  ["Set the rules", "Describe the purchase in plain words. Quotient proposes budget, delivery date, advance limit, warranty and invoice rules, shows the words it relied on, and asks about anything unclear. You confirm every rule."],
  ["Suppliers quote privately", "Each supplier gets a private link, no account needed. They see your rules and the deadline, find out at once if a term breaks a rule, and can revise before bidding closes."],
  ["Compare after close", "When bidding closes, you compare eligible quotes side by side. A separate approver signs off, and a repeated approval returns the same order record."],
] as const;

const LIMITS = [
  "Orders are sandbox records. Issue the real purchase order through your usual process.",
  "Quotient never contacts suppliers. You send each private link yourself.",
  "Sealed bidding is enforced by access checks in the application. Database administrators can read stored prices.",
  "Quotient checks quotation terms. It does not vet a supplier’s identity, solvency or compliance.",
];

function Ctas({ center }: { center?: boolean }) {
  return (
    <div className={`mt-8 flex flex-col gap-3 sm:flex-row ${center ? "sm:justify-center" : ""}`}>
      <Link href="/try" className="inline-flex h-11 items-center justify-center rounded-md bg-slate-900 px-5 text-[15px] font-semibold text-white hover:bg-slate-800">Try a sample request</Link>
      <Link href="/sign-in" className="inline-flex h-11 items-center justify-center rounded-md border border-slate-300 bg-white px-5 text-[15px] font-semibold text-slate-900 hover:bg-slate-100">Sign in</Link>
    </div>
  );
}

function Footer() {
  return (
    <footer className="mt-20 border-t border-slate-200 pt-8 text-sm text-slate-600">
      <h2 className="font-semibold text-slate-900">What Quotient does not do</h2>
      <ul className="mt-3 grid gap-x-8 gap-y-2 sm:grid-cols-2">{LIMITS.map(l => <li key={l} className="flex gap-2"><span aria-hidden>—</span><span>{l}</span></li>)}</ul>
      <p className="mt-8 text-xs text-slate-500">The example on this page is illustrative. Northwind Devices is a fictional supplier.</p>
    </footer>
  );
}

/** Editorial split (chosen over a centered document-first layout, see PLAN.md U-design). */
export function Home() {
  return (
    <Shell role="public" wide right={<Link href="/sign-in" className="font-medium text-slate-900 underline-offset-4 hover:underline">Sign in</Link>}>
      <section className="grid items-start gap-10 pt-4 lg:grid-cols-[1fr_1.15fr] lg:gap-14 lg:pt-12">
        <div>
          <p className="text-sm font-medium text-slate-600">Supplier quotations for purchasing teams in India</p>
          <h1 className="font-display mt-4 text-[2.6rem] font-semibold leading-[1.05] text-slate-900 sm:text-6xl">Catch costly terms before bids close.</h1>
          <p className="mt-6 max-w-xl text-lg leading-relaxed text-slate-700">
            You set the rules. Suppliers see exactly which term breaks them and can revise privately before the deadline. After bidding closes, you compare only the quotes that qualify.
          </p>
          <Ctas />
        </div>
        <div>
          <p className="mb-3 text-sm text-slate-600"><span className="font-semibold text-slate-900">Try it.</span> A supplier asks for 100% upfront on a ₹52 lakh order. The buyer allows 30%.</p>
          <SampleRevision />
        </div>
      </section>
      <section className="mt-20 border-t border-slate-900 pt-8" aria-labelledby="how">
        <h2 id="how" className="font-display text-2xl font-semibold">How a request runs</h2>
        <ol className="mt-6 grid gap-8 md:grid-cols-3">
          {STEPS.map(([t, d], i) => (
            <li key={t}>
              <p className="num font-display text-3xl text-accent-700">{i + 1}</p>
              <h3 className="mt-2 font-semibold">{t}</h3>
              <p className="mt-2 text-[15px] leading-relaxed text-slate-700">{d}</p>
            </li>
          ))}
        </ol>
      </section>
      <Footer />
    </Shell>
  );
}
