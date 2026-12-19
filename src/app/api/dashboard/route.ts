import type { NextRequest } from "next/server";
import { dashboard } from "@/server/reports";
import { withErrors } from "@/server/http";

export function GET(request: NextRequest) {
  return withErrors(async () => {
    return Response.json(await dashboard(request));
  });
}
