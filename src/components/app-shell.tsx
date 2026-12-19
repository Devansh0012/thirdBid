"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { cx } from "@/components/ui";
import { api, ApiRequestError } from "@/lib/api-client";
import { can, type MeResponse, type Membership, type Notification, type Permission } from "@/lib/contract";
import { formatIST } from "@/lib/format";
import { supabaseBrowser } from "@/lib/supabase/client";

type Session = { me: MeResponse; active: Membership; can: (p: Permission) => boolean; refresh: () => void };
const Ctx = createContext<Session | null>(null);
export function useSession(): Session {
  const s = useContext(Ctx);
  if (!s) throw new Error("useSession outside AppShell");
  return s;
}

export const ROLE_LABEL: Record<Membership["role"], string> = {
  ORGANIZATION_ADMIN: "Admin", PROCUREMENT_MANAGER: "Procurement manager", FINANCE_APPROVER: "Finance approver",
};

const NAV: { href: string; label: string; perm: Permission; icon: string }[] = [
  { href: "/app", label: "Dashboard", perm: "dashboard.read", icon: "▦" },
  { href: "/app/rfqs", label: "Requests", perm: "rfq.read", icon: "☰" },
  { href: "/app/approvals", label: "Approvals", perm: "rfq.read", icon: "✓" },
  { href: "/app/orders", label: "Purchase orders", perm: "rfq.read", icon: "⎘" },
  { href: "/app/settings/members", label: "Members", perm: "members.manage", icon: "👥" },
  { href: "/app/settings/policy", label: "Policy defaults", perm: "policy.manage", icon: "⚙" },
];

function Bell() {
  const [data, setData] = useState<{ items: Notification[]; unreadCount: number } | null>(null);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const load = useCallback(() => api.notifications().then(setData).catch(() => {}), []);
  useEffect(() => { load(); const t = setInterval(load, 5000); return () => clearInterval(t); }, [load]);
  useEffect(() => {
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  const unread = data?.unreadCount ?? 0;
  return (
    <div className="relative" ref={ref}>
      <button aria-label={`Notifications, ${unread} unread`} onClick={() => setOpen(!open)} className="relative grid h-9 w-9 place-items-center rounded-xl text-slate-600 hover:bg-slate-100">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0" /></svg>
        {unread > 0 && <span className="absolute -right-0.5 -top-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white">{unread > 9 ? "9+" : unread}</span>}
      </button>
      {open && (
        <div className="absolute right-0 z-30 mt-2 w-[min(22rem,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <span className="text-sm font-semibold">Notifications</span>
            {unread > 0 && <button className="text-xs font-medium text-indigo-600 hover:underline" onClick={() => api.markRead().then(load)}>Mark all read</button>}
          </div>
          <ul className="max-h-96 divide-y divide-slate-100 overflow-y-auto">
            {!data?.items.length && <li className="px-4 py-6 text-center text-sm text-slate-500">You&apos;re all caught up.</li>}
            {data?.items.map((n) => (
              <li key={n.id}>
                <Link href={n.href ?? "#"} onClick={() => { setOpen(false); if (!n.readAt) api.markRead([n.id]).then(load); }} className={cx("block px-4 py-3 hover:bg-slate-50", !n.readAt && "bg-indigo-50/50")}>
                  <p className="flex items-center gap-2 text-sm font-medium">{!n.readAt && <span className="h-2 w-2 rounded-full bg-indigo-600" />}{n.title}</p>
                  <p className="mt-0.5 text-xs text-slate-600">{n.body}</p>
                  <p className="mt-1 text-[11px] text-slate-400">{formatIST(n.createdAt)}</p>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [me, setMe] = useState<MeResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);

  const refresh = useCallback(() => {
    api.me().then((m) => {
      if (!m.memberships.length || !m.activeOrgId) { router.replace("/onboarding"); return; }
      setMe(m);
    }).catch((e) => {
      if (e instanceof ApiRequestError && e.status === 401) router.replace(`/sign-in?next=${encodeURIComponent(pathname)}`);
      else setError((e as Error).message);
    });
  }, [router, pathname]);
  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => setMenu(false), [pathname]);

  async function switchOrg(orgId: string) {
    if (!orgId || orgId === me?.activeOrgId) return;
    await api.setActiveOrg(orgId);
    window.location.assign("/app"); // full reload: every view re-fetches under the new tenant
  }
  async function signOut() {
    await supabaseBrowser().auth.signOut();
    window.location.assign("/sign-in");
  }

  if (error) return <div className="p-8 text-sm text-rose-700">{error}</div>;
  if (!me) return <div className="grid min-h-screen place-items-center"><div className="h-8 w-8 animate-spin rounded-full border-2 border-indigo-600 border-t-transparent" /></div>;
  const active = me.memberships.find((m) => m.orgId === me.activeOrgId)!;
  const session: Session = { me, active, can: (p) => can(active.role, p), refresh };
  const nav = NAV.filter((n) => session.can(n.perm));
  const isActive = (href: string) => (href === "/app" ? pathname === "/app" : pathname.startsWith(href));

  const sidebar = (
    <nav className="flex h-full flex-col gap-1 p-3">
      <Link href="/app" className="mb-4 flex items-center gap-2 px-2 py-1">
        <span className="grid h-8 w-8 place-items-center rounded-lg bg-indigo-600 text-sm font-bold text-white">3B</span>
        <span className="text-lg font-semibold tracking-tight">ThirdBid</span>
      </Link>
      <label className="mb-3 px-1">
        <span className="sr-only">Organization</span>
        <select aria-label="Switch organization" value={active.orgId} onChange={(e) => switchOrg(e.target.value)} className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium">
          {me.memberships.map((m) => <option key={m.orgId} value={m.orgId}>{m.orgName}</option>)}
        </select>
      </label>
      {nav.map((n) => (
        <Link key={n.href} href={n.href} className={cx("flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition", isActive(n.href) ? "bg-indigo-50 text-indigo-700" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900")}>
          <span aria-hidden className="w-4 text-center">{n.icon}</span>{n.label}
        </Link>
      ))}
      <div className="mt-auto rounded-xl border border-slate-200 p-3">
        <p className="truncate text-sm font-medium">{me.user.fullName ?? me.user.email}</p>
        <p className="truncate text-xs text-slate-500">{me.user.email}</p>
        <p className="mt-1 inline-block rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">{ROLE_LABEL[active.role]}</p>
        <button onClick={signOut} className="mt-3 block w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">Sign out</button>
      </div>
    </nav>
  );

  return (
    <Ctx.Provider value={session}>
      <div className="min-h-screen lg:grid lg:grid-cols-[16rem_1fr]">
        <aside className="hidden border-r border-slate-200 bg-white lg:block"><div className="sticky top-0 h-screen">{sidebar}</div></aside>
        {menu && (
          <div className="fixed inset-0 z-40 lg:hidden">
            <div className="absolute inset-0 bg-slate-900/40" onClick={() => setMenu(false)} />
            <aside className="absolute inset-y-0 left-0 w-72 bg-white shadow-xl">{sidebar}</aside>
          </div>
        )}
        <div className="min-w-0">
          <header className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-slate-200 bg-white/85 px-4 py-3 backdrop-blur sm:px-6">
            <div className="flex items-center gap-3">
              <button aria-label="Open menu" className="grid h-9 w-9 place-items-center rounded-xl hover:bg-slate-100 lg:hidden" onClick={() => setMenu(true)}>☰</button>
              <span className="truncate text-sm font-semibold text-slate-700">{active.orgName}</span>
              <span className="hidden rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800 sm:inline">Sandbox</span>
            </div>
            <Bell />
          </header>
          <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">{children}</main>
        </div>
      </div>
    </Ctx.Provider>
  );
}
