import type { NextRequest } from "next/server";
import { financeDecision } from "@/server/comparison";
import { requireBuyer } from "@/server/buyer";
import { DecisionSchema } from "@/lib/contract";
import { withErrors, body, validate, type RfqContext } from "@/server/http";

export function POST(request: NextRequest, context: RfqContext) {
  return withErrors(async () => {
    const buyer = await requireBuyer(request, "approval.decide");
    const input = validate(DecisionSchema, await body(request));
    return Response.json(await financeDecision((await context.params).id, buyer, input));
  });
}
