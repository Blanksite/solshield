import { NextResponse } from "next/server";
import { buildGuardErrorResponse, guardApiRoute } from "@/lib/api-guard";
import { JsonBodyTooLargeError, readBoundedJsonObject } from "@/lib/bounded-json";
import { traceMoney } from "@/lib/money-trail-sources";
import { takeTerminalTrail } from "@/lib/terminal-quota";
import type { TrailEvent } from "@/lib/terminal-trail";
import { isSolanaPrivateKey, readTerminalInput } from "@/lib/wallet-terminal";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
const TIME_TO_LOOK = 48_000;

/** Follows the money of one transaction and sends every step as soon as it is found. Nothing is stored. */
export async function POST(req: Request) {
  const guard = await guardApiRoute(req, { profile: "web-tool", kind: "fresh", consumeDailyBudget: false });
  if (!guard.ok) return buildGuardErrorResponse(guard);
  const headers = { ...guard.rateHeaders, "Cache-Control": "private, no-store, no-transform" };
  const json = (body: unknown, status: number) => NextResponse.json(body, { status, headers });
  let id: unknown;
  try { ({ id } = await readBoundedJsonObject(req, 1024)); }
  catch (error) { return json({ error: "Invalid input." }, error instanceof JsonBodyTooLargeError ? 413 : 400); }
  const read = readTerminalInput(typeof id === "string" ? id : "");
  // The page checks this too. A private key must never travel on to a public node.
  if (read.kind !== "transaction" || (!read.id.startsWith("0x") && await isSolanaPrivateKey(read.id))) return json({ error: "Enter a transaction ID." }, 400);
  const quota = await takeTerminalTrail(guard.clientIp);
  if (quota !== "ok") return json({ error: "The daily number of money trails is used up.", limit: quota }, 429);

  const encoder = new TextEncoder(), trail = traceMoney(read.id, Date.now() + TIME_TO_LOOK);
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: TrailEvent) => controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
      try {
        for await (const event of trail) {
          if (req.signal.aborted) break;
          send(event);
        }
      } catch {
        try { send({ type: "error" }); } catch { /* The reader left. */ }
      }
      try { controller.close(); } catch { /* Already closed. */ }
    },
    async cancel() { await trail.return(undefined); },
  });
  return new Response(stream, { headers: { ...headers, "Content-Type": "application/x-ndjson; charset=utf-8", "X-Accel-Buffering": "no" } });
}
