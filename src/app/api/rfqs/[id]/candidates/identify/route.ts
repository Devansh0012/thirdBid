import type { NextRequest } from "next/server";
import { IdentifySchema } from "@/lib/contract";
import { getBuyerRfqPolicy, requireBuyer } from "@/server/buyer";
import { identifyCompany } from "@/server/discovery";
import { body, validate, withErrors, type RfqContext } from "@/server/http";

export function POST(request: NextRequest, context: RfqContext) {
  return withErrors(async () => {
    const buyer = await requireBuyer(request, "rfq.write");
    const { id } = await context.params;
    const policy = await getBuyerRfqPolicy(id, buyer);
    const input = validate(IdentifySchema, await body(request));
    return Response.json({ match: await identifyCompany(input, policy) });
  });
}
