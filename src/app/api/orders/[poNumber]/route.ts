import type { NextRequest } from "next/server";
import { withErrors } from "@/server/http";
import { buyerOrderDocument } from "@/server/orders";

export function GET(request: NextRequest, context: { params: Promise<{ poNumber: string }> }) {
  return withErrors(async () => Response.json(await buyerOrderDocument(request,(await context.params).poNumber)));
}
