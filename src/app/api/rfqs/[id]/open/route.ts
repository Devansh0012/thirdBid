import type { NextRequest } from "next/server";
import { OpenRfqSchema } from "@/lib/contract";
import { requireBuyer } from "@/server/buyer";
import { body, type RfqContext, validate, withErrors } from "@/server/http";
import { openRfq } from "@/server/rfqs";

export function POST(request: NextRequest, context: RfqContext) {
  return withErrors(async () => {
    const owner = await requireBuyer(request, "rfq.write");
    const input = validate(OpenRfqSchema, await body(request));
    return Response.json(await openRfq((await context.params).id, owner, input));
  });
}
