import type { NextRequest } from "next/server";
import { getBuyerRfqPolicy, requireBuyer } from "@/server/buyer";
import { discoverCandidates } from "@/server/discovery";
import { withErrors, type RfqContext } from "@/server/http";

export function GET(request: NextRequest, context: RfqContext) {
  return withErrors(async () => {
    const buyer = requireBuyer(request);
    const { id } = await context.params;
    const policy = getBuyerRfqPolicy(id, buyer);
    return Response.json(await discoverCandidates(policy));
  });
}
