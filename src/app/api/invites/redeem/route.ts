import type { NextRequest } from "next/server";
import { z } from "zod";
import { body, validate, withErrors } from "@/server/http";
import { redeem } from "@/server/supplier";

const invitation = z.object({ token: z.string().min(1) });

export function POST(request: NextRequest) {
  return withErrors(async () => redeem(request, validate(invitation, await body(request)).token));
}
