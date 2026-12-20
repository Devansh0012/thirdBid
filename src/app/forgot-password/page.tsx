"use client";
import Link from "next/link";
import { useState } from "react";
import { AuthFrame, SubmitButton } from "@/components/auth";
import { ErrorBanner, Field, inputCls } from "@/components/ui";
import { supabaseBrowser } from "@/lib/supabase/client";

export default function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    const redirectTo = `${window.location.origin}/auth/callback?next=/reset-password`;
    const { error } = await supabaseBrowser().auth.resetPasswordForEmail(email.trim(), { redirectTo });
    setBusy(false);
    // Same message whether or not the address has an account, so the form cannot be used to discover users.
    if (error && error.status !== 400 && error.status !== 404) setError("We could not send the email right now. Try again in a few minutes.");
    else setSent(true);
  }
  return (
    <AuthFrame title="Reset your password" subtitle="We will email you a link to choose a new password."
      footer={<Link href="/sign-in" className="font-semibold text-slate-900 underline underline-offset-2">Back to sign in</Link>}>
      {sent ? (
        <p role="status" className="rounded-md border border-slate-200 bg-white p-4 text-sm text-slate-800">If an account exists for <b>{email.trim()}</b>, an email with a reset link is on its way. The link works once and expires. Check spam if it does not arrive within a few minutes.</p>
      ) : (
        <form onSubmit={onSubmit} className="space-y-4">
          <Field label="Work email"><input type="email" autoComplete="email" required className={inputCls} value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
          <ErrorBanner error={error} />
          <SubmitButton busy={busy}>Email me a reset link</SubmitButton>
        </form>
      )}
    </AuthFrame>
  );
}
