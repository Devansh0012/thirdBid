import type { NextRequest } from "next/server";
import { buyerView } from "@/server/comparison";
import { type RfqContext, withErrors } from "@/server/http";

export function GET(request: NextRequest, context: RfqContext) {
  return withErrors(async () => Response.json(await buyerView((await context.params).id, request)));
}
