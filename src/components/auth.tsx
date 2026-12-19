"use client";
import Link from "next/link";
import { cx } from "@/components/ui";

export function AuthFrame({ title, subtitle, children, footer }: { title: string; subtitle?: string; children: React.ReactNode; footer?: React.ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <aside className="relative hidden overflow-hidden bg-gradient-to-br from-indigo-700 via-indigo-600 to-violet-600 p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <Link href="/" className="flex items-center gap-2">
          <span className="grid h-9 w-9 place-items-center rounded-lg bg-white/15 text-sm font-bold">3B</span>
          <span className="text-xl font-semibold">ThirdBid</span>
        </Link>
        <div>
          <p className="text-3xl font-bold leading-tight">Sealed quotes, the same rules for every supplier, and finance approval before any purchase order.</p>
          <ul className="mt-8 space-y-3 text-indigo-100">
            <li>✓ Suppliers respond through a private link, without creating an account</li>
            <li>✓ Each quote is checked against your rules, and every finding points to the term that caused it</li>
            <li>✓ Finance approves every order, and the person who recommends cannot approve</li>
          </ul>
        </div>
        <p className="text-xs text-indigo-200">Sandbox environment · fictional suppliers and orders</p>
      </aside>
      <main className="flex items-center justify-center px-4 py-10 sm:px-8">
        <div className="w-full max-w-md">
          <Link href="/" className="mb-8 flex items-center gap-2 lg:hidden">
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-indigo-600 text-sm font-bold text-white">3B</span>
            <span className="text-lg font-semibold">ThirdBid</span>
          </Link>
          <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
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
    <button type="submit" disabled={busy} className={cx("flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-60", className)}>
      {busy && <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />}{children}
    </button>
  );
}

/** Only allow same-site relative redirects. */
export function safeNext(raw: string | null, fallback = "/app"): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) return fallback;
  return raw;
}
