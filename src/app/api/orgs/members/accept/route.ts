import type { NextRequest } from "next/server";
import { acceptMember } from "@/server/organizations";
import { AcceptMemberInviteSchema } from "@/lib/contract";
import { withErrors, body, validate } from "@/server/http";

export function POST(request: NextRequest) {
  return withErrors(async () => {
    const input = validate(AcceptMemberInviteSchema, await body(request));
    return acceptMember(request, input.token);
  });
}
