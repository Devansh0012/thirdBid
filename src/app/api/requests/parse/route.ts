import type { NextRequest } from "next/server";
import { ParseRequestSchema } from "@/lib/contract";
import { extractRequirements } from "@/server/ai/extract";
import { requireBuyer } from "@/server/buyer";
import { rateLimit, body, validate, withErrors } from "@/server/http";

export function POST(request: NextRequest) {
  return withErrors(async () => {
    const buyer = await requireBuyer(request, "rfq.write");
    rateLimit("parse", buyer.userId);
    const { text } = validate(ParseRequestSchema, await body(request));
    return Response.json(await extractRequirements(text));
  });
}
