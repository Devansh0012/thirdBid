import type { NextRequest } from "next/server";
import { members } from "@/server/organizations";
import { requireBuyer } from "@/server/buyer";
import { withErrors } from "@/server/http";

export function GET(request: NextRequest) {
  return withErrors(async () => {
    const buyer = await requireBuyer(request, "members.manage");
    return Response.json(await members(buyer));
  });
}
