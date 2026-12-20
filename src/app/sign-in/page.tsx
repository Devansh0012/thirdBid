"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { AuthFrame, SubmitButton, safeNext } from "@/components/auth";
import { ErrorBanner, Field, inputCls } from "@/components/ui";
import { supabaseBrowser } from "@/lib/supabase/client";

function SignInForm() {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(params.get("error"));
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      const { error } = await supabaseBrowser().auth.signInWithPassword({ email: email.trim(), password });
      if (error) throw error;
      router.replace(next);
      router.refresh();
    } catch (err) {
      setError((err as Error).message === "Invalid login credentials" ? "Email or password is incorrect." : (err as Error).message);
      setBusy(false);
    }
  }

  return (
    <AuthFrame title="Sign in" subtitle="Welcome back to your procurement workspace."
      footer={<>New to Quotient? <Link href={`/sign-up${next !== "/app" ? `?next=${encodeURIComponent(next)}` : ""}`} className="font-semibold text-slate-900 underline underline-offset-2">Create an account</Link></>}>
      <form onSubmit={onSubmit} className="space-y-4">
        <Field label="Work email"><input type="email" autoComplete="email" required className={inputCls} value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <Field label="Password"><input type="password" autoComplete="current-password" required className={inputCls} value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        <p className="-mt-2 text-right text-sm"><Link href="/forgot-password" className="text-slate-700 underline underline-offset-2">Forgot password?</Link></p>
        <ErrorBanner error={error} />
        <SubmitButton busy={busy}>Sign in</SubmitButton>
      </form>
      <p className="mt-6 rounded-md bg-slate-100 px-3 py-2 text-xs text-slate-700">Supplier? You don&apos;t need an account. Open the private link the buyer sent you.</p>
    </AuthFrame>
  );
}

export default function SignInPage() {
  return <Suspense><SignInForm /></Suspense>;
}
