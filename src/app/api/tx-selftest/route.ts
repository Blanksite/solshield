import { NextResponse } from "next/server";
import { readTransaction } from "@/lib/read-transaction";
import { txVerdict } from "@/lib/terminal-transaction";
export const maxDuration = 60; export const dynamic = "force-dynamic";
/** Only on this test branch. Never merge. */
export async function GET(request: Request) {
  if (process.env.VERCEL_ENV !== "preview") return NextResponse.json({ error: "Not here." }, { status: 404 });
  const found = await readTransaction(new URL(request.url).searchParams.get("id") ?? "").catch(error => String(error));
  return NextResponse.json({ found, verdict: found && typeof found !== "string" ? txVerdict(found.facts) : null });
}
