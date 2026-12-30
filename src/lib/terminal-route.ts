import { NextResponse } from "next/server";
import { buildGuardErrorResponse, guardApiRoute } from "./api-guard";
import { JsonBodyTooLargeError, readBoundedJsonObject } from "./bounded-json";

type Reply = { status?: number; body: unknown };

/** The shared part of the terminal's routes: same callers, same limits, nothing cached. */
export function terminalRoute(profile: "web-ai" | "web-tool", maxBytes: number, handle: (body: Record<string, unknown>, clientIp: string) => Promise<Reply>, kind: "fresh" | "read" = "fresh") {
  return async (req: Request) => {
    const guard = await guardApiRoute(req, { profile, kind, consumeDailyBudget: false });
    if (!guard.ok) return buildGuardErrorResponse(guard);
    const json = ({ status = 200, body }: Reply) => NextResponse.json(body, { status, headers: { ...guard.rateHeaders, "Cache-Control": "private, no-store" } });
    let body: Record<string, unknown>;
    try {
      body = await readBoundedJsonObject(req, maxBytes);
    } catch (error) {
      return error instanceof JsonBodyTooLargeError ? json({ status: 413, body: { error: "Your message is too long." } }) : json({ status: 400, body: { error: "Invalid input." } });
    }
    try {
      return json(await handle(body, guard.clientIp));
    } catch {
      return json({ status: 503, body: { error: "This check isn’t available right now. Try again shortly." } });
    }
  };
}
