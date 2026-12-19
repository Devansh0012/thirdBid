import type { NextRequest } from "next/server";
import { OpenRfqSchema } from "@/lib/contract";
import { requireBuyer } from "@/server/buyer";
import { body, type RfqContext, validate, withErrors } from "@/server/http";
import { openRfq } from "@/server/rfqs";

export function POST(request: NextRequest, context: RfqContext) {
  return withErrors(async () => {
    const owner = requireBuyer(request);
    const input = validate(OpenRfqSchema, await body(request));
    return Response.json(openRfq((await context.params).id, owner, input));
  });
}
