"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { AuthFrame, SubmitButton } from "@/components/auth";
import { ErrorBanner, Field, inputCls } from "@/components/ui";
import { api, ApiRequestError } from "@/lib/api-client";
import type { MeResponse } from "@/lib/contract";

export default function OnboardingPage() {
  const router = useRouter();
  const [me, setMe] = useState<MeResponse | null>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.me().then(setMe).catch((e) => {
      if (e instanceof ApiRequestError && e.status === 401) router.replace("/sign-in?next=/onboarding");
      else setError((e as Error).message);
    });
  }, [router]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    try { await api.createOrg(name.trim()); router.replace("/app"); router.refresh(); }
    catch (err) { setError((err as Error).message); setBusy(false); }
  }

  return (
    <AuthFrame title="Set up your organization" subtitle={me ? `Signed in as ${me.user.email}` : undefined}>
      {me && me.memberships.length > 0 && (
        <div className="mb-6 rounded-xl border border-indigo-200 bg-indigo-50 p-4 text-sm">
          <p className="font-medium text-indigo-900">You already belong to {me.memberships.map((m) => m.orgName).join(", ")}.</p>
          <Link href="/app" className="mt-2 inline-block font-semibold text-indigo-700 hover:underline">Go to your workspace →</Link>
        </div>
      )}
      <form onSubmit={onSubmit} className="space-y-4">
        <Field label="Organization name" hint="You'll be its administrator. You can invite procurement managers and finance approvers next.">
          <input required minLength={2} maxLength={80} className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="Acme Technologies" />
        </Field>
        <ErrorBanner error={error} />
        <SubmitButton busy={busy}>Create organization</SubmitButton>
      </form>
      <p className="mt-6 text-sm text-slate-600">Joining an existing team? Ask your administrator for an invitation link, then open it while signed in with the invited email address.</p>
    </AuthFrame>
  );
}
