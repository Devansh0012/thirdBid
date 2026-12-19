import type { NextRequest } from "next/server";
import { buyerSession } from "@/server/buyer";
import { withErrors } from "@/server/http";

export function POST(request: NextRequest) {
  return withErrors(() => buyerSession(request));
}
