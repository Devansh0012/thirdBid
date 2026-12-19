"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { AuthFrame, SubmitButton, safeNext } from "@/components/auth";
import { ErrorBanner, Field, inputCls } from "@/components/ui";
import { supabaseBrowser } from "@/lib/supabase/client";

function SignUpForm() {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get("next"), "/onboarding");
  const [form, setForm] = useState({ fullName: "", email: "", password: "" });
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (form.password.length < 10) { setError("Use at least 10 characters for your password."); return; }
    setBusy(true); setError(null);
    try {
      const { data, error } = await supabaseBrowser().auth.signUp({
        email: form.email.trim(),
        password: form.password,
        options: { data: { full_name: form.fullName.trim() }, emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}` },
      });
      if (error) throw error;
      if (data.session) { router.replace(next); router.refresh(); return; }
      setSent(true);
    } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  }

  if (sent) {
    return (
      <AuthFrame title="Check your email" subtitle={`We sent a confirmation link to ${form.email}.`} footer={<Link href="/sign-in" className="font-semibold text-indigo-600 hover:underline">Back to sign in</Link>}>
        <p className="text-sm text-slate-600">Open the link to verify your address. You will then set up or join your organization.</p>
      </AuthFrame>
    );
  }

  return (
    <AuthFrame title="Create your account" subtitle="Set up procurement for your organization in minutes."
      footer={<>Already have an account? <Link href="/sign-in" className="font-semibold text-indigo-600 hover:underline">Sign in</Link></>}>
      <form onSubmit={onSubmit} className="space-y-4">
        <Field label="Full name"><input autoComplete="name" required className={inputCls} value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} /></Field>
        <Field label="Work email"><input type="email" autoComplete="email" required className={inputCls} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
        <Field label="Password" hint="At least 10 characters."><input type="password" autoComplete="new-password" required className={inputCls} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></Field>
        <ErrorBanner error={error} />
        <SubmitButton busy={busy}>Create account</SubmitButton>
      </form>
    </AuthFrame>
  );
}

export default function SignUpPage() {
  return <Suspense><SignUpForm /></Suspense>;
}
