import type { NextRequest } from "next/server";
import { requireBuyer } from "@/server/buyer";
import { buyerView } from "@/server/comparison";
import { type RfqContext, withErrors } from "@/server/http";

export function GET(request: NextRequest, context: RfqContext) {
  return withErrors(async () => Response.json(await buyerView((await context.params).id, await requireBuyer(request))));
}
