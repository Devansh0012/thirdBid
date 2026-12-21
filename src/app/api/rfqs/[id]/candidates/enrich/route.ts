import type { NextRequest } from "next/server";
import { EnrichSchema } from "@/lib/contract";
import { getBuyerRfqPolicy, requireBuyer } from "@/server/buyer";
import { enrichForBuyer } from "@/server/discovery";
import { rateLimit, body, validate, withErrors, type RfqContext } from "@/server/http";

/** On-demand Company Enrich + commercial-role contacts for one candidate. Spends provider credits; no outreach. */
export function POST(request: NextRequest, context: RfqContext) {
  return withErrors(async () => {
    const buyer = await requireBuyer(request, "rfq.write");
    rateLimit("discovery", buyer.userId);
    const { id } = await context.params;
    const policy = await getBuyerRfqPolicy(id, buyer);
    const input = validate(EnrichSchema, await body(request));
    return Response.json(await enrichForBuyer(input.crustdataId, input.includeContacts, policy.deliveryCity));
  });
}
