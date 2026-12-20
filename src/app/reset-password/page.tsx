"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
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
  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (password.length < 10) { setError("Use at least 10 characters."); return; }
    if (password !== confirm) { setError("The two passwords do not match."); return; }
    setBusy(true); setError(null);
    const { error } = await supabaseBrowser().auth.updateUser({ password });
    if (error) { setError(error.status === 401 || /session/i.test(error.message) ? "This reset link has expired. Request a new one." : error.message); setBusy(false); return; }
    router.replace("/app");
  }
  return (
    <AuthFrame title="Choose a new password" footer={<Link href="/forgot-password" className="font-semibold text-slate-900 underline underline-offset-2">Request a new link</Link>}>
      <form onSubmit={onSubmit} className="space-y-4">
        <Field label="New password" hint="At least 10 characters."><input type="password" autoComplete="new-password" required className={inputCls} value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        <Field label="Repeat new password"><input type="password" autoComplete="new-password" required className={inputCls} value={confirm} onChange={(e) => setConfirm(e.target.value)} /></Field>
        <ErrorBanner error={error} />
        <SubmitButton busy={busy}>Save new password</SubmitButton>
      </form>
    </AuthFrame>
  );
}
