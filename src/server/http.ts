import { NextResponse, type NextRequest } from "next/server";
import type { z } from "zod";
import { ERROR_STATUS, type ErrorCode } from "@/lib/contract";

export type RfqContext = { params: Promise<{ id: string }> };

class ApiFailure extends Error {
  constructor(readonly code: ErrorCode, message: string) { super(message); }
}

export function fail(code: ErrorCode, message: string): never {
  throw new ApiFailure(code, message);
}

export async function withErrors(handler: () => Response | Promise<Response>) {
  try {
    const response = await handler();
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    const known = error instanceof ApiFailure;
    const code = known ? error.code : "INTERNAL_ERROR";
    const message = known ? error.message : "Unable to process request. Please retry.";
    return NextResponse.json({ error: { code, message } }, {
      status: known ? ERROR_STATUS[error.code] : 500,
      headers: { "Cache-Control": "private, no-store" },
    });
  }
}

export async function body(request: NextRequest): Promise<unknown> {
  try { return await request.json(); }
  catch { fail("VALIDATION_FAILED", "Send a JSON request body."); }
}

export function validate<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    const issue = result.error.issues[0];
    fail("VALIDATION_FAILED", "Check " + (issue?.path.join(".") || "the submitted fields") + ".");
  }
  return result.data;
}

export function sessionResponse(request: NextRequest, name: string, value: string, data: object, maxAge?: number) {
  const response = NextResponse.json(data);
  response.cookies.set(name, value, {
    httpOnly: true, sameSite: "lax", secure: request.nextUrl.protocol === "https:", path: "/", maxAge,
  });
  return response;
}
