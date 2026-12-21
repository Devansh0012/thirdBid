"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { cx } from "@/components/ui";
import { api, setShownSession, ApiRequestError } from "@/lib/api-client";
import { can, type MeResponse, type Membership, type Notification, type Permission } from "@/lib/contract";
import { formatIST } from "@/lib/format";
import { supabaseBrowser } from "@/lib/supabase/client";

type Session = { me: MeResponse; active: Membership; can: (p: Permission) => boolean; refresh: () => void };
const Ctx = createContext<Session | null>(null);
function announce(kind: "org" | "signout") {
  try { const c = new BroadcastChannel("quotient-session"); c.postMessage({ kind }); c.close(); } catch { /* best effort */ }
}
/** Drafts and one-time supplier links live in sessionStorage; nothing of the previous account may remain. */
function clearTabData() {
  try { sessionStorage.clear(); } catch { /* storage unavailable */ }
}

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
      <button aria-label={unread > 0 ? `${unread > 9 ? "9+" : unread} unread notifications` : "Notifications"} onClick={() => setOpen(!open)} className="relative grid h-9 w-9 place-items-center rounded-xl text-slate-600 hover:bg-slate-100">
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

const CrumbCtx = createContext<(title: string | null) => void>(() => {});
/** Pages call this to label the last breadcrumb (e.g. the request title). */
export function useBreadcrumbTitle(title: string | null | undefined) {
  const set = useContext(CrumbCtx);
  useEffect(() => { set(title ?? null); return () => set(null); }, [title, set]);
}
const SEGMENT: Record<string, string> = { app: "Home", rfqs: "Requests", new: "New request", approvals: "Approvals", orders: "Purchase orders", settings: "Settings", members: "Members", policy: "Policy defaults" };

function Breadcrumbs({ pathname, title }: { pathname: string; title: string | null }) {
  const parts = pathname.split("/").filter(Boolean);
  const crumbs = parts.map((p, i) => ({ href: "/" + parts.slice(0, i + 1).join("/"), label: SEGMENT[p] ?? (i === parts.length - 1 && title ? title : p.length > 14 ? p.slice(0, 8) + "…" : p) }));
  return (
    <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-sm">
      {crumbs.map((c, i) => (
        <span key={c.href} className="flex min-w-0 items-center gap-1.5">
          {i > 0 && <span className="text-slate-300">/</span>}
          {i === crumbs.length - 1 ? <span className="truncate font-medium text-slate-900">{c.label}</span> : <Link href={c.href} className="truncate text-slate-500 hover:text-slate-900">{c.label}</Link>}
        </span>
      ))}
    </nav>
  );
}

function initials(s: string) { return s.split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((x) => x[0]!.toUpperCase()).join(""); }

function AccountMenu({ me, active, onSwitch, onSignOut }: { me: MeResponse; active: Membership; onSwitch: (id: string) => void; onSignOut: () => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close); return () => document.removeEventListener("mousedown", close);
  }, []);
  const name = me.user.fullName ?? me.user.email;
  return (
    <div className="relative" ref={ref}>
      <button aria-label={`${initials(name)}: account menu`} aria-expanded={open} onClick={() => setOpen(!open)} className="grid h-8 w-8 place-items-center rounded-full bg-slate-900 text-[11px] font-semibold text-white ring-2 ring-white hover:bg-slate-700">{initials(name)}</button>
      {open && (
        <div className="absolute right-0 z-40 mt-2 w-72 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg">
          <div className="border-b border-slate-100 px-4 py-3">
            <p className="truncate text-sm font-semibold">{name}</p>
            <p className="truncate text-xs text-slate-500">{me.user.email}</p>
            <p className="mt-1.5 inline-flex rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-700">{ROLE_LABEL[active.role]} · {active.orgName}</p>
          </div>
          {me.memberships.length > 1 && (
            <div className="border-b border-slate-100 py-1">
              <p className="px-4 pb-1 pt-2 text-[11px] font-medium uppercase tracking-wide text-slate-400">Switch organization</p>
              {me.memberships.map((m) => (
                <button key={m.orgId} onClick={() => onSwitch(m.orgId)} className="flex w-full items-center justify-between px-4 py-2 text-left text-sm hover:bg-slate-50">
                  <span className="truncate">{m.orgName}</span>{m.orgId === active.orgId && <span className="text-xs text-slate-400">current</span>}
                </button>
              ))}
            </div>
          )}
          <div className="py-1">
            {can(active.role, "members.manage") && <Link href="/app/settings/members" onClick={() => setOpen(false)} className="block px-4 py-2 text-sm hover:bg-slate-50">Members &amp; roles</Link>}
            <button onClick={onSignOut} className="block w-full px-4 py-2 text-left text-sm text-rose-700 hover:bg-rose-50">Sign out</button>
          </div>
        </div>
      )}
    </div>
  );
}

const ICONS: Record<string, React.ReactNode> = {
  "/app": <path d="M3 13h8V3H3zm0 8h8v-6H3zm10 0h8V11h-8zm0-18v6h8V3z" />,
  "/app/rfqs": <path d="M4 6h16M4 12h16M4 18h10" />,
  "/app/approvals": <path d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />,
  "/app/orders": <path d="M7 3h10l4 4v14H3V3h4zm0 0v5h8V3M7 13h10M7 17h6" />,
  "/app/settings/members": <path d="M16 11a4 4 0 10-8 0 4 4 0 008 0zM4 21a8 8 0 0116 0" />,
  "/app/settings/policy": <path d="M12 3l8 4v5c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7z" />,
};

export function AppShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [me, setMe] = useState<MeResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [crumbTitle, setCrumbTitle] = useState<string | null>(null);
  useEffect(() => { setCollapsed(localStorage.getItem("thirdbid:sidebar") === "collapsed"); }, []);
  const toggleCollapsed = () => setCollapsed((c) => { localStorage.setItem("thirdbid:sidebar", c ? "open" : "collapsed"); return !c; });

  const shownRef = useRef<{ userId: string; orgId: string } | null>(null);
  const refresh = useCallback(() => {
    api.me().then((m) => {
      if (!m.memberships.length || !m.activeOrgId) { router.replace("/onboarding"); return; }
      // A different user or organisation than the one on screen: start this tab again rather than mixing data.
      if (shownRef.current && (shownRef.current.userId !== m.user.id || shownRef.current.orgId !== m.activeOrgId)) { window.location.assign(`/app?changed=${shownRef.current.userId !== m.user.id ? "session" : "org"}`); return; }
      shownRef.current = { userId: m.user.id, orgId: m.activeOrgId };
      // Set before children render: their effects run before this component's, and every call needs the headers.
      setShownSession({ userId: m.user.id, orgId: m.activeOrgId });
      setMe(m);
    }).catch((e) => {
      if (e instanceof ApiRequestError && e.status === 401) router.replace(`/sign-in?next=${encodeURIComponent(pathname)}`);
      else setError((e as Error).message);
    });
  }, [router, pathname]);
  useEffect(() => { refresh(); }, [refresh]);
  // Bind API calls to the user and organisation this tab shows, and follow changes made in other tabs.
  useEffect(() => {
    let channel: BroadcastChannel | null = null;
    try {
      channel = new BroadcastChannel("quotient-session");
      channel.onmessage = (e: MessageEvent<{ kind: string }>) => {
        if (e.data?.kind === "signout") { clearTabData(); window.location.assign("/sign-in"); }
        else if (e.data?.kind === "org") window.location.assign("/app?changed=org");
      };
    } catch { /* older browsers: the server check (409) still protects every call */ }
    return () => channel?.close();
  }, [me]);
  useEffect(() => setMenu(false), [pathname]);

  async function switchOrg(orgId: string) {
    if (!orgId || orgId === me?.activeOrgId) return;
    await api.setActiveOrg(orgId);
    announce("org");
    window.location.assign("/app"); // full reload: every view re-fetches under the new tenant
  }
  async function signOut() {
    await supabaseBrowser().auth.signOut();
    clearTabData();
    announce("signout");
    window.location.assign("/sign-in");
  }

  if (error) return <div className="grid min-h-screen place-items-center p-8"><div className="max-w-md rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">{error} <button className="ml-2 font-semibold underline" onClick={refresh}>Retry</button></div></div>;
  if (!me) return <div className="grid min-h-screen place-items-center"><div className="h-6 w-6 animate-spin rounded-full border-2 border-slate-900 border-t-transparent" /></div>;
  const active = me.memberships.find((m) => m.orgId === me.activeOrgId)!;
  const session: Session = { me, active, can: (p) => can(active.role, p), refresh };
  const nav = NAV.filter((n) => session.can(n.perm));
  const isActive = (href: string) => (href === "/app" ? pathname === "/app" : pathname.startsWith(href));

  const sidebar = (mini: boolean) => (
    <nav className="flex h-full flex-col gap-0.5 p-2.5">
      <div className={cx("mb-3 flex items-center gap-2.5 rounded-lg px-2 py-2", mini && "justify-center px-0")}>
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-slate-900 text-[12px] font-bold text-white">{initials(active.orgName)}</span>
        {!mini && <div className="min-w-0"><p className="truncate text-sm font-semibold leading-tight">{active.orgName}</p><p className="text-[11px] leading-tight text-slate-500">Quotient · {ROLE_LABEL[active.role]}</p></div>}
      </div>
      {nav.map((n) => (
        <Link key={n.href} href={n.href} title={mini ? n.label : undefined} className={cx("flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[13.5px] font-medium transition", mini && "justify-center px-0 py-2", isActive(n.href) ? "bg-slate-100 text-slate-900" : "text-slate-600 hover:bg-slate-50 hover:text-slate-900")}>
          <svg aria-hidden width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">{ICONS[n.href]}</svg>
          {!mini && n.label}
        </Link>
      ))}
      {session.can("rfq.write") && (
        <Link href="/app/rfqs/new" title={mini ? "New request" : undefined} className={cx("mt-3 flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[13px] font-medium text-slate-700 shadow-sm hover:bg-slate-50", mini && "px-0")}>
          <span aria-hidden>＋</span>{!mini && "New request"}
        </Link>
      )}
      <div className="mt-auto space-y-1">
        <span className={cx("block rounded-md bg-amber-50 px-2 py-1 text-center text-[11px] font-medium text-amber-800", mini && "px-0")}>{mini ? "SBX" : "Sandbox · no real orders"}</span>
        <button onClick={toggleCollapsed} aria-label={mini ? "Expand sidebar" : "Collapse sidebar"} className="hidden w-full items-center justify-center gap-2 rounded-lg px-2 py-1.5 text-xs text-slate-500 hover:bg-slate-50 lg:flex">
          <span aria-hidden>{mini ? "»" : "«"}</span>{!mini && "Collapse"}
        </button>
      </div>
    </nav>
  );

  return (
    <Ctx.Provider value={session}>
      <CrumbCtx.Provider value={setCrumbTitle}>
        <div className={cx("min-h-screen bg-slate-50/60 lg:grid", collapsed ? "lg:grid-cols-[4rem_1fr]" : "lg:grid-cols-[15rem_1fr]")}>
          <aside className="no-print hidden border-r border-slate-200/80 bg-white lg:block"><div className="sticky top-0 h-screen">{sidebar(collapsed)}</div></aside>
          {menu && (
            <div className="no-print fixed inset-0 z-40 lg:hidden">
              <div className="absolute inset-0 bg-slate-900/30" onClick={() => setMenu(false)} />
              <aside className="absolute inset-y-0 left-0 w-72 bg-white shadow-xl">{sidebar(false)}</aside>
            </div>
          )}
          <div className="min-w-0">
            <header className="no-print sticky top-0 z-20 flex h-14 items-center justify-between gap-3 border-b border-slate-200/80 bg-white/90 px-4 backdrop-blur sm:px-6">
              <div className="flex min-w-0 items-center gap-3">
                <button aria-label="Open menu" className="grid h-8 w-8 place-items-center rounded-lg text-slate-600 hover:bg-slate-100 lg:hidden" onClick={() => setMenu(true)}>☰</button>
                <Breadcrumbs pathname={pathname} title={crumbTitle} />
              </div>
              <div className="flex items-center gap-1.5">
                <Bell />
                <AccountMenu me={me} active={active} onSwitch={switchOrg} onSignOut={signOut} />
              </div>
            </header>
            <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">{children}</main>
          </div>
        </div>
      </CrumbCtx.Provider>
    </Ctx.Provider>
  );
}
