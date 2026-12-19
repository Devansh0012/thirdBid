import type { NextRequest } from "next/server";
import { CreateOrgSchema } from "@/lib/contract";
import { createOrg } from "@/server/buyer";
import { body, validate, withErrors } from "@/server/http";

export function POST(request: NextRequest) {
  return withErrors(async () => createOrg(request, validate(CreateOrgSchema, await body(request)).name));
}
