import type { NextRequest } from "next/server";
import { orders } from "@/server/orders";
import { requireBuyer } from "@/server/buyer";
import { withErrors } from "@/server/http";

export function GET(request: NextRequest) {
  return withErrors(async () => {
    const buyer = await requireBuyer(request, "rfq.read");
    return Response.json(await orders(buyer.orgId));
  });
}
