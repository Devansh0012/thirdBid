import type { NextRequest } from "next/server";
import { recommend } from "@/server/comparison";
import { requireBuyer } from "@/server/buyer";
import { RecommendSchema } from "@/lib/contract";
import { withErrors, body, validate, type RfqContext } from "@/server/http";

export function POST(request: NextRequest, context: RfqContext) {
  return withErrors(async () => {
    const buyer = await requireBuyer(request, "rfq.recommend");
    const input = validate(RecommendSchema, await body(request));
    return Response.json(await recommend((await context.params).id, buyer, input));
  });
}
