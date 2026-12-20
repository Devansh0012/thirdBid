"use client";
import Link from "next/link";
import { Brand, cx } from "@/components/ui";

export function AuthFrame({ title, subtitle, children, footer }: { title: string; subtitle?: string; children: React.ReactNode; footer?: React.ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[1fr_1.1fr]">
      <aside className="hidden border-r border-slate-200 bg-slate-100 p-12 lg:flex lg:flex-col lg:justify-between">
        <Link href="/" aria-label="Quotient home"><Brand /></Link>
        <div className="max-w-md">
          <p className="font-display text-3xl font-semibold leading-tight text-slate-900">The same rules for every supplier, and a second person to approve every order.</p>
          <ul className="mt-8 space-y-3 text-[15px] text-slate-700">
            <li className="flex gap-3"><span aria-hidden className="text-accent-700">—</span>Suppliers respond through a private link, without an account.</li>
            <li className="flex gap-3"><span aria-hidden className="text-accent-700">—</span>Each quote is checked against your rules, and every finding names the term that caused it.</li>
            <li className="flex gap-3"><span aria-hidden className="text-accent-700">—</span>The person who recommends an order cannot approve it.</li>
          </ul>
        </div>
        <p className="text-xs text-slate-600">Orders created in Quotient are sandbox records. Issue real purchase orders through your usual process.</p>
      </aside>
      <main className="flex items-center justify-center px-4 py-10 sm:px-8">
        <div className="w-full max-w-md">
          <Link href="/" className="mb-10 inline-block lg:hidden" aria-label="Quotient home"><Brand /></Link>
          <h1 className="font-display text-3xl font-semibold tracking-tight">{title}</h1>
          {subtitle && <p className="mt-1 text-sm text-slate-600">{subtitle}</p>}
          <div className="mt-6">{children}</div>
          {footer && <div className="mt-6 text-center text-sm text-slate-600">{footer}</div>}
        </div>
      </main>
    </div>
  );
}

export function SubmitButton({ busy, children, className }: { busy: boolean; children: React.ReactNode; className?: string }) {
  return (
    <button type="submit" disabled={busy} className={cx("flex w-full items-center justify-center gap-2 rounded-md bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:opacity-60", className)}>
      {busy && <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />}{children}
    </button>
  );
}

/** Only allow same-site relative redirects. */
export function safeNext(raw: string | null, fallback = "/app"): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) return fallback;
  return raw;
}
