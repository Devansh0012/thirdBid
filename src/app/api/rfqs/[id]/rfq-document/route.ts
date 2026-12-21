import type { NextRequest } from "next/server";
import type { RfqDocument } from "@/lib/contract";
import { generateRfqDocument, hashOf, loadArtifact, saveArtifact } from "@/server/ai/documents";
import { requireBuyer } from "@/server/buyer";
import { buyerView } from "@/server/comparison";
import { rateLimit, withErrors, type RfqContext } from "@/server/http";

async function load(request: NextRequest, context: RfqContext, generate: boolean) {
  const buyer = await requireBuyer(request, generate ? "rfq.write" : "rfq.read");
  if (generate) rateLimit("generate", buyer.userId);
  const { id } = await context.params;
  const view = await buyerView(id, request);
  const inputHash = hashOf({ title: view.title, policy: view.policy, closesAt: view.closesAt });
  const saved = await loadArtifact<RfqDocument>(id, "RFQ_DOCUMENT", "", inputHash);
  if (saved || !generate) return saved;
  const doc = await generateRfqDocument(view.title, view.policy, view.closesAt);
  await saveArtifact(buyer.orgId, id, "RFQ_DOCUMENT", "", inputHash, doc.ai?.model ?? "deterministic", doc);
  return doc;
}

export function GET(request: NextRequest, context: RfqContext) {
  return withErrors(async () => Response.json({ document: await load(request, context, false) }));
}
export function POST(request: NextRequest, context: RfqContext) {
  return withErrors(async () => Response.json({ document: await load(request, context, true) }));
}
