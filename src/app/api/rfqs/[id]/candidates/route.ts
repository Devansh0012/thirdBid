import type { NextRequest } from "next/server";
import { getBuyerRfqPolicy, requireBuyer } from "@/server/buyer";
import { discoverForRequest } from "@/server/discovery";
import { rateLimit, withErrors, type RfqContext } from "@/server/http";

/** Saved discovery run for this request, or a new run with ?refresh=1 (LIVE/CACHED/DEMO labelled). */
export function GET(request: NextRequest, context: RfqContext) {
  return withErrors(async () => {
    const buyer = await requireBuyer(request, "rfq.write");
    rateLimit("discovery", buyer.userId);
    const { id } = await context.params;
    const policy = await getBuyerRfqPolicy(id, buyer); // 403/404 outside the buyer's org
    const refresh = request.nextUrl.searchParams.get("refresh") === "1";
    return Response.json(await discoverForRequest({ orgId: buyer.orgId, requestId: id, userId: buyer.userId, req: policy, refresh }));
  });
}
