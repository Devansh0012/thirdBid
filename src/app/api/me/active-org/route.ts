import type { NextRequest } from "next/server";
import { SetActiveOrgSchema } from "@/lib/contract";
import { activate, me } from "@/server/buyer";
import { body, fail, validate, withErrors } from "@/server/http";

export function POST(request: NextRequest) {
  return withErrors(async () => {
    const { orgId } = validate(SetActiveOrgSchema, await body(request));
    const membership = (await me(request)).memberships.find(m => m.orgId === orgId);
    if (!membership) fail("FORBIDDEN", "Join this organization first.");
    return activate(request, membership);
  });
}
