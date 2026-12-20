"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { Eligibility, Finding, RfqState } from "@/lib/contract";
import { formatCountdown, formatDate, formatINR } from "@/lib/format";

export function cx(...c: (string | false | null | undefined)[]) { return c.filter(Boolean).join(" "); }

/** Wordmark. The repository and identifiers stay "thirdbid"; the public brand is Quotient. */
export function Brand({ className, tone = "ink" }: { className?: string; tone?: "ink" | "paper" }) {
  return (
    <span className={cx("inline-flex items-baseline gap-1.5", className)}>
      <span className={cx("font-display text-[1.35rem] font-semibold leading-none tracking-tight", tone === "paper" ? "text-white" : "text-slate-900")}>Quotient</span>
      <span aria-hidden className="h-1.5 w-1.5 translate-y-[-1px] rounded-full bg-accent-500" />
    </span>
  );
}

export function Shell({ children, role, right, wide }: { children: React.ReactNode; role: "buyer" | "supplier" | "public"; right?: React.ReactNode; wide?: boolean }) {
  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50/90 backdrop-blur">
        <div className={cx("mx-auto flex items-center justify-between gap-3 px-4 py-3 sm:px-6", wide ? "max-w-7xl" : "max-w-6xl")}>
          <Link href={role === "supplier" ? "/supplier" : "/"} className="flex items-center gap-2 rounded-sm" aria-label="Quotient home">
            <Brand />
          </Link>
          <div className="flex items-center gap-3 text-sm text-slate-600">
            {role === "supplier" && <span className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700">Private supplier link</span>}
            {right}
          </div>
        </div>
      </header>
      <main className={cx("mx-auto px-4 py-6 sm:px-6 sm:py-8", wide ? "max-w-7xl" : "max-w-6xl")}>{children}</main>
    </div>
  );
}

export function Card({ children, className, title, action }: { children: React.ReactNode; className?: string; title?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section className={cx("rounded-xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-6", className)}>
      {(title || action) && (
        <div className="mb-4 flex items-start justify-between gap-3">
          {title && <h2 className="text-[15px] font-semibold tracking-tight text-slate-900">{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function Button({ variant = "primary", className, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "danger" | "ghost" }) {
  return (
    <button
      {...props}
      className={cx(
        "inline-flex h-9 items-center justify-center gap-2 rounded-lg px-3.5 text-sm font-medium transition focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50",
        variant === "primary" && "bg-slate-900 text-white shadow-sm hover:bg-slate-800",
        variant === "secondary" && "border border-slate-200 bg-white text-slate-800 shadow-sm hover:bg-slate-50",
        variant === "danger" && "bg-rose-600 text-white hover:bg-rose-700",
        variant === "ghost" && "text-slate-600 hover:bg-slate-100",
        className,
      )}
    />
  );
}

export function Field({ label, hint, children, error }: { label: string; hint?: React.ReactNode; children: React.ReactNode; error?: string | null }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium text-slate-700">{label}</span>
      {children}
      {hint && !error && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
      {error && <span className="mt-1 block text-xs font-medium text-rose-600">{error}</span>}
    </label>
  );
}

export const inputCls = "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm shadow-sm outline-none transition placeholder:text-slate-400 focus:border-slate-400 focus:ring-4 focus:ring-slate-100";

export function ErrorBanner({ error }: { error: string | null }) {
  if (!error) return null;
  return <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</div>;
}

const STATE_STYLE: Record<RfqState, string> = {
  DRAFT: "bg-slate-100 text-slate-700",
  OPEN: "bg-emerald-100 text-emerald-800",
  CLOSED: "bg-amber-100 text-amber-800",
  ORDERED: "bg-indigo-100 text-indigo-800",
};
export function StateBadge({ state }: { state: RfqState }) {
  return <span className={cx("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold", STATE_STYLE[state])}>
    {state === "OPEN" && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-600" />}{state}</span>;
}

const ELIG: Record<Eligibility, [string, string]> = {
  ELIGIBLE: ["Eligible", "bg-emerald-100 text-emerald-800"],
  INELIGIBLE: ["Ineligible", "bg-rose-100 text-rose-800"],
  NEEDS_CLARIFICATION: ["Needs clarification", "bg-amber-100 text-amber-800"],
};
export function EligibilityBadge({ e }: { e: Eligibility }) {
  const [label, cls] = ELIG[e];
  return <span className={cx("inline-flex rounded-full px-2.5 py-1 text-xs font-semibold", cls)}>{label}</span>;
}

const RULE_LABEL: Record<Finding["rule"], string> = {
  SPEC: "Specification & quantity", TOTAL: "Total within budget", DELIVERY: "Delivery date",
  ADVANCE: "Advance payment", WARRANTY: "Manufacturer warranty", INVOICE: "GST invoice",
};
function formatActual(f: Finding): string {
  if (f.actual === null || f.actual === undefined) return "not declared";
  if (typeof f.actual === "boolean") return f.actual ? "Yes" : "No";
  if (f.rule === "TOTAL" && typeof f.actual === "number") return formatINR(f.actual) + " total";
  if (f.rule === "ADVANCE") return `${f.actual}%`;
  if (f.rule === "DELIVERY" && typeof f.actual === "string") return formatDate(f.actual);
  return String(f.actual);
}

export function FindingsList({ findings, compact }: { findings: Finding[]; compact?: boolean }) {
  const order = { FAIL: 0, UNKNOWN: 1, PASS: 2 } as const;
  const sorted = [...findings].sort((a, b) => order[a.status] - order[b.status]);
  return (
    <ul className="space-y-2">
      {sorted.map((f) => (
        <li key={f.rule} className={cx("rounded-xl border px-3 py-2.5 text-sm",
          f.status === "FAIL" && "border-rose-200 bg-rose-50",
          f.status === "UNKNOWN" && "border-amber-200 bg-amber-50",
          f.status === "PASS" && "border-slate-200 bg-white")}>
          <div className="flex items-start gap-2">
            <span aria-hidden className={cx("mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full text-[11px] font-bold text-white",
              f.status === "FAIL" ? "bg-rose-600" : f.status === "UNKNOWN" ? "bg-amber-500" : "bg-emerald-600")}>
              {f.status === "FAIL" ? "✕" : f.status === "UNKNOWN" ? "?" : "✓"}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="font-semibold">{RULE_LABEL[f.rule]}</span>
                <span className="text-xs text-slate-500">{f.status}</span>
              </div>
              {(!compact || f.status !== "PASS") && (
                <>
                  <p className="mt-0.5 text-slate-700">{f.message}</p>
                  <p className="mt-1 text-xs text-slate-500">Submitted: <b>{formatActual(f)}</b> · Required: <b>{f.expected}</b></p>
                </>
              )}
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Countdown driven by server time offset. */
export function useServerClock(serverNow: string | undefined) {
  const [offset, setOffset] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { if (serverNow) setOffset(new Date(serverNow).getTime() - Date.now()); }, [serverNow]);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 250); return () => clearInterval(t); }, []);
  return now + offset;
}

export function Countdown({ closesAt, serverNow, size = "md" }: { closesAt: string; serverNow: string; size?: "md" | "lg" }) {
  const now = useServerClock(serverNow);
  const left = new Date(closesAt).getTime() - now;
  const urgent = left > 0 && left < 15000;
  return (
    <div className={cx("font-mono font-bold tabular-nums", size === "lg" ? "text-4xl sm:text-5xl" : "text-2xl", left <= 0 ? "text-slate-400" : urgent ? "text-rose-600" : "text-slate-900")} aria-live="polite">
      {left <= 0 ? "Closed" : formatCountdown(left)}
    </div>
  );
}

export function Stat({ label, value, sub }: { label: string; value: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-slate-200/80 bg-white px-4 py-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <div className="text-[12px] font-medium text-slate-500">{label}</div>
      <div className="tabular mt-1 text-2xl font-semibold tracking-tight text-slate-900">{value}</div>
      {sub && <div className="mt-0.5 text-xs text-slate-500">{sub}</div>}
    </div>
  );
}
