import type { NextRequest } from "next/server";
import { notifications } from "@/server/reports";
import { withErrors } from "@/server/http";

export function GET(request: NextRequest) {
  return withErrors(async () => {
    return Response.json(await notifications(request, request.nextUrl.searchParams.get("unread") === "1"));
  });
}
