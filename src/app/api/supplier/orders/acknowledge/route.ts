import type { NextRequest } from "next/server";
import { acknowledge } from "@/server/supplier";
import { withErrors } from "@/server/http";

export function POST(request: NextRequest) {
  return withErrors(async () => {
    return Response.json(await acknowledge(request));
  });
}
