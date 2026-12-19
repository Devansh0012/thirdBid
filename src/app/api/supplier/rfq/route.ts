import type { NextRequest } from "next/server";
import { withErrors } from "@/server/http";
import { supplierView } from "@/server/supplier";

export function GET(request: NextRequest) {
  return withErrors(() => Response.json(supplierView(request)));
}
