import type { NextRequest } from "next/server";
import { ApproveSchema } from "@/lib/contract";
import { requireBuyer } from "@/server/buyer";
import { approve } from "@/server/comparison";
import { body, type RfqContext, validate, withErrors } from "@/server/http";

export function POST(request: NextRequest, context: RfqContext) {
  return withErrors(async () => {
    const owner = requireBuyer(request);
    const input = validate(ApproveSchema, await body(request));
    return Response.json(approve((await context.params).id, owner, input.bidVersionId));
  });
}
