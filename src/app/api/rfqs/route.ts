import type { NextRequest } from "next/server";
import { CreateRfqSchema } from "@/lib/contract";
import { requireBuyer } from "@/server/buyer";
import { body, validate, withErrors } from "@/server/http";
import { createRfq, listRfqs } from "@/server/rfqs";

export function GET(request: NextRequest) {
  return withErrors(() => Response.json(listRfqs(requireBuyer(request))));
}

export function POST(request: NextRequest) {
  return withErrors(async () => {
    const owner = requireBuyer(request);
    const input = validate(CreateRfqSchema, await body(request));
    return Response.json(createRfq(owner, input), { status: 201 });
  });
}
