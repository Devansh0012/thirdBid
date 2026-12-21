"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { AuthFrame, SubmitButton } from "@/components/auth";
import { ErrorBanner, Field, inputCls } from "@/components/ui";
import { supabaseBrowser } from "@/lib/supabase/client";

/** Reached from the recovery email via /auth/callback, which has already exchanged the link for a session. */
export default function ResetPassword() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [account, setAccount] = useState<string | null | undefined>(undefined);
  // Show which account the recovery link signed in, so a password is never changed for the wrong person.
  const [subject, setSubject] = useState<string | null>(null);
  useEffect(() => {
    const client = supabaseBrowser();
    client.auth.getUser().then((res: { data: { user: { id: string; email?: string } | null } }) => { setAccount(res.data.user?.email ?? null); setSubject(res.data.user?.id ?? null); }).catch(() => setAccount(null));
    // Any sign-in or sign-out in another tab invalidates this form: the recovery link belonged to one account.
    const { data } = client.auth.onAuthStateChange((event: string) => { if (event === "SIGNED_IN" || event === "SIGNED_OUT" || event === "USER_UPDATED") client.auth.getUser().then((res: { data: { user: { id: string } | null } }) => { if (res.data.user?.id !== subjectRef.current) setAccount(null); }); });
    return () => data.subscription.unsubscribe();
  }, []);
  const subjectRef = useRef<string | null>(null);
  useEffect(() => { subjectRef.current = subject; }, [subject]);
  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (password.length < 10) { setError("Use at least 10 characters."); return; }
    if (password !== confirm) { setError("The two passwords do not match."); return; }
    setBusy(true); setError(null);
    // Re-check the signed-in account right before changing anything.
    const { data: current } = await supabaseBrowser().auth.getUser();
    if (!subject || current.user?.id !== subject) { setAccount(null); setError("The signed-in account changed. Open the reset link from your email again."); setBusy(false); return; }
    const { error } = await supabaseBrowser().auth.updateUser({ password });
    if (error) { setError(error.status === 401 || /session/i.test(error.message) ? "This reset link has expired. Request a new one." : error.message); setBusy(false); return; }
    router.replace("/app");
  }
  return (
    <AuthFrame title="Choose a new password" footer={<Link href="/forgot-password" className="font-semibold text-slate-900 underline underline-offset-2">Request a new link</Link>}>
      {account === null && <p role="alert" className="mb-4 rounded-md border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">This reset link has expired or was already used. Request a new one.</p>}
      {account && <p className="mb-4 text-sm text-slate-700">Setting a new password for <b>{account}</b>. If that is not you, <Link href="/sign-in" className="underline">sign in</Link> instead.</p>}
      <form onSubmit={onSubmit} className="space-y-4">
        <Field label="New password" hint="At least 10 characters."><input type="password" autoComplete="new-password" required className={inputCls} value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        <Field label="Repeat new password"><input type="password" autoComplete="new-password" required className={inputCls} value={confirm} onChange={(e) => setConfirm(e.target.value)} /></Field>
        <ErrorBanner error={error} />
        <SubmitButton busy={busy || !account}>Save new password</SubmitButton>
      </form>
    </AuthFrame>
  );
}
