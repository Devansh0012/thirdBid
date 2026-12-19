import type { NextRequest } from "next/server";
import { CreateRfqSchema } from "@/lib/contract";
import { requireBuyer } from "@/server/buyer";
import { body, validate, withErrors } from "@/server/http";
import { createRfq, listRfqs } from "@/server/rfqs";

export function GET(request: NextRequest) {
  return withErrors(async () => Response.json(await listRfqs(await requireBuyer(request))));
}

export function POST(request: NextRequest) {
  return withErrors(async () => {
    const owner = await requireBuyer(request, "rfq.write");
    const input = validate(CreateRfqSchema, await body(request));
    return Response.json(await createRfq(owner, input), { status: 201 });
  });
}
