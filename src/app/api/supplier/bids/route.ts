import type { NextRequest } from "next/server";
import { BidSubmissionSchema } from "@/lib/contract";
import { body, validate, withErrors } from "@/server/http";
import { checkScope, submitBid } from "@/server/supplier";

export function POST(request: NextRequest) {
  return withErrors(async () => {
    const value = await body(request);
    checkScope(value);
    const input = validate(BidSubmissionSchema.strict(), value);
    return Response.json(await submitBid(request, input), { status: 201 });
  });
}
