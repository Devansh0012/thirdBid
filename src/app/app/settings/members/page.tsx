"use client";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ROLE_LABEL, useSession } from "@/components/app-shell";
import { Button, Card, ErrorBanner, Field, inputCls } from "@/components/ui";
import { ApiRequestError, api, handleAuthError } from "@/lib/api-client";
import type { MemberInvite, OrgMember, OrgRole } from "@/lib/contract";
import { formatIST } from "@/lib/format";

const ROLES: OrgRole[] = ["ORGANIZATION_ADMIN", "PROCUREMENT_MANAGER", "FINANCE_APPROVER"];

export default function MembersPage() {
  const router = useRouter();
  const { me, can } = useSession();
  const [members, setMembers] = useState<OrgMember[] | null>(null);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<OrgRole>("PROCUREMENT_MANAGER");
  const [invite, setInvite] = useState<MemberInvite | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const fail = (e: unknown) => { if (!handleAuthError(e)) setError((e as Error).message); };
  const load = useCallback(() => api.members().then(setMembers).catch(fail), []);
  useEffect(() => { if (!can("members.manage")) { router.replace("/app"); return; } load(); }, [can, router, load]);

  async function onInvite(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError(null);
    try { setInvite(await api.inviteMember(email.trim(), role)); setEmail(""); } catch (err) { fail(err); } finally { setBusy(false); }
  }
  async function changeRole(userId: string, r: OrgRole) {
    setError(null);
    try { await api.updateMemberRole(userId, r); await load(); } catch (err) { fail(err); }
  }
  async function remove(userId: string) {
    setRemoving(null);
    try {
      await api.removeMember(userId);
      if (userId === me.user.id) { window.location.assign("/app"); return; }
      await load();
    } catch (err) {
      if (err instanceof ApiRequestError && err.code === "LAST_ADMIN") { setError("Every organisation needs at least one admin. Make someone else an admin first."); return; }
      fail(err);
    }
  }
  const link = invite ? `${window.location.origin}${invite.url}` : "";

  return (
    <div className="space-y-6">
      <div><h1 className="text-2xl font-bold tracking-tight">Members</h1><p className="text-sm text-slate-600">Roles control what each person can do. The server enforces every permission.</p></div>
      <ErrorBanner error={error} />
      <Card title="Invite a teammate">
        <form onSubmit={onInvite} className="grid gap-3 sm:grid-cols-[1fr_14rem_auto] sm:items-end">
          <Field label="Email"><input type="email" required className={inputCls} value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
          <Field label="Role"><select className={inputCls} value={role} onChange={(e) => setRole(e.target.value as OrgRole)}>{ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select></Field>
          <Button type="submit" disabled={busy}>Create invite link</Button>
        </form>
        {invite && (
          <div className="mt-4 rounded-xl border border-indigo-200 bg-indigo-50 p-3 text-sm">
            <p className="font-medium">Send this link to {invite.email} (shown once; expires {formatIST(invite.expiresAt)}):</p>
            <input readOnly onFocus={(e) => e.currentTarget.select()} className={`${inputCls} mt-2 font-mono text-xs`} value={link} aria-label="Invitation link" />
            <p className="mt-1 text-xs text-slate-600">No email is sent from this sandbox. The invitee signs in with this address and opens the link.</p>
          </div>
        )}
      </Card>
      <Card title="Team">
        {!members && <p className="text-sm text-slate-500">Loading…</p>}
        <ul className="divide-y divide-slate-100">
          {members?.map((m) => (
            <li key={m.userId} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0"><p className="truncate font-medium">{m.fullName ?? m.email}{m.userId === me.user.id && <span className="ml-2 text-xs text-slate-500">(you)</span>}</p><p className="truncate text-xs text-slate-500">{m.email} · joined {formatIST(m.joinedAt)}</p></div>
              <div className="flex items-center gap-2">
                <select aria-label={`Role for ${m.email}`} className="rounded-md border border-slate-300 px-2 py-1.5 text-sm" value={m.role} onChange={(e) => changeRole(m.userId, e.target.value as OrgRole)}>
                  {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                </select>
                {removing === m.userId ? (
                  <span className="flex items-center gap-1.5 text-sm">
                    <span className="text-slate-700">{m.userId === me.user.id ? "Leave this organisation?" : "Remove access now?"}</span>
                    <button type="button" className="rounded-md bg-rose-700 px-2.5 py-1.5 font-semibold text-white" onClick={() => remove(m.userId)}>Remove</button>
                    <button type="button" className="rounded-md px-2 py-1.5 text-slate-700 underline" onClick={() => setRemoving(null)}>Cancel</button>
                  </span>
                ) : (
                  <button type="button" className="rounded-md px-2 py-1.5 text-sm text-slate-700 underline-offset-2 hover:underline" onClick={() => setRemoving(m.userId)} aria-label={`Remove ${m.email}`}>{m.userId === me.user.id ? "Leave" : "Remove"}</button>
                )}
              </div>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
