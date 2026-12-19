import type { NextRequest } from "next/server";
import { dashboard } from "@/server/reports";
import { requireBuyer } from "@/server/buyer";
import { withErrors } from "@/server/http";

export function GET(request: NextRequest) {
  return withErrors(async () => {
    const buyer = await requireBuyer(request, "dashboard.read");
    return Response.json(await dashboard(buyer));
  });
}
