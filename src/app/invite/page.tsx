"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Card, Shell } from "@/components/ui";
import { api } from "@/lib/api-client";

export default function InvitePage() {
  const router = useRouter();
  const [msg, setMsg] = useState("Opening your private invitation…");
  const [failed, setFailed] = useState(false);
  const once = useRef(false);
  useEffect(() => {
    if (once.current) return;
    once.current = true;
    const token = new URLSearchParams(window.location.hash.slice(1)).get("token");
    history.replaceState(null, "", "/invite"); // keep the token out of history and screenshots
    if (!token) { setFailed(true); setMsg("This invitation link is incomplete. Ask the buyer for a new link."); return; }
    api.redeem(token)
      .then(() => router.replace("/supplier"))
      .catch((e: Error & { code?: string }) => {
        setFailed(true);
        setMsg(e.code === "INVITE_USED"
          ? "This invitation was already opened. Go back to the browser where you first opened it (your offer is there), or ask the buyer for a new link."
          : e.message);
      });
  }, [router]);
  return (
    <Shell role="supplier">
      <Card className="mx-auto max-w-md text-center">
        <p className={failed ? "text-rose-700" : "text-slate-700"}>{msg}</p>
        {!failed && <div className="mx-auto mt-4 h-6 w-6 animate-spin rounded-full border-2 border-indigo-600 border-t-transparent" />}
      </Card>
    </Shell>
  );
}
