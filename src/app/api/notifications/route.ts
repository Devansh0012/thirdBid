import type { NextRequest } from "next/server";
import { notifications } from "@/server/reports";
import { requireBuyer } from "@/server/buyer";
import { withErrors } from "@/server/http";

export function GET(request: NextRequest) {
  return withErrors(async () => {
    const buyer = await requireBuyer(request, "rfq.read");
    return Response.json(await notifications(buyer, request.nextUrl.searchParams.get("unread") === "1"));
  });
}
