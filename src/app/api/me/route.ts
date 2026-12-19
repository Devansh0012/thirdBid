import type { NextRequest } from "next/server";
import { ACTIVE_ORG_COOKIE } from "@/lib/contract";
import { me } from "@/server/buyer";
import { sessionResponse, withErrors } from "@/server/http";

export function GET(request: NextRequest) {
  return withErrors(async () => {
    const data = await me(request);
    const current = request.cookies.get(ACTIVE_ORG_COOKIE)?.value;
    if (current !== data.activeOrgId && data.activeOrgId) {
      return sessionResponse(request, ACTIVE_ORG_COOKIE, data.activeOrgId, data, 60 * 86400);
    }
    return Response.json(data);
  });
}
