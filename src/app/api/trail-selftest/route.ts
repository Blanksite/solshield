import { NextResponse } from "next/server";
import { traceMoney } from "@/lib/money-trail-sources";
export const maxDuration = 60;
export const dynamic = "force-dynamic";
/** Only on this test branch. Never merge. */
export async function GET(request: Request) {
  if (process.env.VERCEL_ENV !== "preview") return NextResponse.json({ error: "Not here." }, { status: 404 });
  const id = new URL(request.url).searchParams.get("id") ?? "", log: string[] = [], began = Date.now(), real = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = String(input instanceof Request ? input.url : input), t = Date.now();
    try { const response = await real(input, init); log.push(`${response.status} ${Date.now() - t}ms ${url.slice(0, 150)}`); return response; }
    catch (error) { log.push(`ERR ${Date.now() - t}ms ${url.slice(0, 150)} ${String(error).slice(0, 60)}`); throw error; }
  };
  const events: unknown[] = [];
  try { for await (const event of traceMoney(id, began + 50_000)) events.push({ at: Date.now() - began, ...event }); }
  catch (error) { events.push({ error: String(error) }); }
  finally { globalThis.fetch = real; }
  return NextResponse.json({ ms: Date.now() - began, events, log });
}
