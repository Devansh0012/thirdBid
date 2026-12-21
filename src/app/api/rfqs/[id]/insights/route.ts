import type { NextRequest } from "next/server";
import type { RfqInsights } from "@/lib/contract";
import { generateInsights, hashOf, insightFacts, loadArtifact, saveArtifact } from "@/server/ai/documents";
import { requireBuyer } from "@/server/buyer";
import { buyerView } from "@/server/comparison";
import { rateLimit, fail, withErrors, type RfqContext } from "@/server/http";

/** AI comparison + decision summary for a closed round. Cached per exact facts. */
export function GET(request: NextRequest, context: RfqContext) {
  return withErrors(async () => {
    const buyer = await requireBuyer(request, "rfq.read");
    rateLimit("generate", buyer.userId);
    const { id } = await context.params;
    const view = await buyerView(id, request);
    if (view.state !== "CLOSED" && view.state !== "ORDERED") fail("RFQ_NOT_CLOSED", "Insights are available after bidding closes.");
    const inputHash = hashOf({ facts: insightFacts(view), decision: view.decision });
    const saved = await loadArtifact<RfqInsights>(id, "INSIGHTS", "", inputHash);
    if (saved) return Response.json(saved);
    const insights = await generateInsights(view);
    await saveArtifact(buyer.orgId, id, "INSIGHTS", "", inputHash, insights.ai?.model ?? "deterministic", insights);
    return Response.json(insights);
  });
}
