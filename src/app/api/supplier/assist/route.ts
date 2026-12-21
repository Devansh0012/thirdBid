import type { NextRequest } from "next/server";
import type { SupplierAssist } from "@/lib/contract";
import { generateSupplierAssist, hashOf, loadArtifact, saveArtifact } from "@/server/ai/documents";
import { db } from "@/server/db";
import { rateLimit, withErrors } from "@/server/http";
import { supplierView } from "@/server/supplier";

/** Explanations + deterministic compliant counteroffer for the supplier's own latest revision. */
export function GET(request: NextRequest) {
  return withErrors(async () => {
    const view = await supplierView(request); // supplier session only; own data only
    rateLimit("generate", view.supplier.id);
    const latest = view.versions.at(-1) ?? null;
    if (!latest) return Response.json(await generateSupplierAssist(view.rfq.policy, null));
    const inputHash = hashOf({ id: latest.id, findings: latest.findings, policy: view.rfq.policy });
    const saved = await loadArtifact<SupplierAssist>(view.rfq.id, "SUPPLIER_ASSIST", latest.id, inputHash);
    if (saved) return Response.json(saved);
    const assist = await generateSupplierAssist(view.rfq.policy, latest);
    const [row] = await db().query<{ org_id: string }>("SELECT org_id FROM procurement_requests WHERE id=$1", [view.rfq.id]);
    if (row) await saveArtifact(row.org_id, view.rfq.id, "SUPPLIER_ASSIST", latest.id, inputHash, assist.ai?.model ?? "deterministic", assist);
    return Response.json(assist);
  });
}
