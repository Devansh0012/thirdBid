import type { NextRequest } from "next/server";
import { ParseRequestSchema } from "@/lib/contract";
import { requireBuyer } from "@/server/buyer";
import { body, validate, withErrors } from "@/server/http";
import { parseRequest } from "@/server/parse";

export function POST(request: NextRequest) {
  return withErrors(async () => {
    requireBuyer(request);
    const { text } = validate(ParseRequestSchema, await body(request));
    return Response.json(parseRequest(text));
  });
}
