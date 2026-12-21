import type { NextRequest } from "next/server";
import { inviteMember } from "@/server/organizations";
import { requireBuyer } from "@/server/buyer";
import { InviteMemberSchema } from "@/lib/contract";
import { rateLimit, withErrors, body, validate } from "@/server/http";

export function POST(request: NextRequest) {
  return withErrors(async () => {
    const buyer = await requireBuyer(request, "members.manage");
    rateLimit("memberInvite", buyer.userId);
    const input = validate(InviteMemberSchema, await body(request));
    return Response.json(await inviteMember(buyer, input));
  });
}
