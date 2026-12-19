import type { NextRequest } from "next/server";
import { getBuyerRfqPolicy, requireBuyer } from "@/server/buyer";
import { discoverCandidates } from "@/server/discovery";
import { withErrors, type RfqContext } from "@/server/http";

export function GET(request: NextRequest, context: RfqContext) {
  return withErrors(async () => {
    const buyer = await requireBuyer(request, "rfq.write");
    const { id } = await context.params;
    const policy = await getBuyerRfqPolicy(id, buyer);
    return Response.json(await discoverCandidates(policy));
  });
}
