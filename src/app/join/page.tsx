"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { AuthFrame } from "@/components/auth";
import { api, ApiRequestError } from "@/lib/api-client";

const KEY = "thirdbid:pending-join";

export default function JoinPage() {
  const router = useRouter();
  const [msg, setMsg] = useState("Accepting your invitation…");
  const [failed, setFailed] = useState(false);
  const once = useRef(false);
  useEffect(() => {
    if (once.current) return;
    once.current = true;
    const fromHash = new URLSearchParams(window.location.hash.slice(1)).get("token");
    if (fromHash) { sessionStorage.setItem(KEY, fromHash); history.replaceState(null, "", "/join"); }
    const token = fromHash ?? sessionStorage.getItem(KEY);
    if (!token) { setFailed(true); setMsg("This invitation link is incomplete. Ask your administrator for a new one."); return; }
    api.acceptInvite(token)
      .then(async (m) => { sessionStorage.removeItem(KEY); await api.setActiveOrg(m.orgId).catch(() => {}); router.replace("/app"); })
      .catch((e) => {
        if (e instanceof ApiRequestError && e.status === 401) { router.replace("/sign-in?next=/join"); return; }
        setFailed(true);
        setMsg(e instanceof ApiRequestError && e.code === "INVITE_EMAIL_MISMATCH" ? "This invitation was sent to a different email address. Sign in with the invited address." : (e as Error).message);
      });
  }, [router]);
  return (
    <AuthFrame title="Join organization" footer={failed ? <Link href="/sign-in" className="font-semibold text-indigo-600 hover:underline">Sign in with another account</Link> : undefined}>
      <p className={failed ? "text-rose-700" : "text-slate-700"}>{msg}</p>
      {!failed && <div className="mt-4 h-6 w-6 animate-spin rounded-full border-2 border-indigo-600 border-t-transparent" />}
    </AuthFrame>
  );
}
