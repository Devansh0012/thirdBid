import type { NextRequest } from "next/server";
import { updateRole } from "@/server/organizations";
import { requireBuyer } from "@/server/buyer";
import { UpdateMemberRoleSchema } from "@/lib/contract";
import { withErrors, body, validate } from "@/server/http";

export function PATCH(request: NextRequest, context: { params: Promise<{ userId: string }> }) {
  return withErrors(async () => {
    const buyer = await requireBuyer(request, "members.manage");
    const input = validate(UpdateMemberRoleSchema, await body(request));
    return Response.json(await updateRole(buyer, (await context.params).userId, input.role));
  });
}
