import type { NextRequest } from "next/server";
import { OrgPolicyDefaultsSchema } from "@/lib/contract";
import { requireBuyer } from "@/server/buyer";
import { body, validate, withErrors } from "@/server/http";
import { policyDefaults } from "@/server/organizations";

export function GET(request: NextRequest) {
  return withErrors(async () => Response.json(await policyDefaults(await requireBuyer(request))));
}

export function PUT(request: NextRequest) {
  return withErrors(async () => {
    const buyer = await requireBuyer(request,"policy.manage");
    const input = validate(OrgPolicyDefaultsSchema,await body(request));
    return Response.json(await policyDefaults(buyer,input));
  });
}
