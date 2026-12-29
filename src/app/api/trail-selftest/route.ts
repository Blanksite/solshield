import { NextResponse } from "next/server";
import { traceMoney, solanaRpc } from "@/lib/money-trail-sources";
import { readEvidence } from "@/lib/drain-evidence";
export const maxDuration = 60;
export const dynamic = "force-dynamic";
/** Only on this test branch. Never merge. */
export async function GET(request: Request) {
  if (process.env.VERCEL_ENV !== "preview") return NextResponse.json({ error: "Not here." }, { status: 404 });
  const query = new URL(request.url).searchParams, t = Date.now(), wallet = query.get("wallet"), cause = query.get("cause"), id = query.get("id");
  if (wallet) {
    const rows: { signature: string; blockTime: number; err: unknown }[] = []; let before: string | undefined;
    for (let i = 0; i < 4; i++) { const page = await solanaRpc("getSignaturesForAddress", [wallet, { commitment: "finalized", limit: 1000, ...(before ? { before } : {}) }]) as typeof rows; rows.push(...page); if (page.length < 1000) break; before = page.at(-1)?.signature; }
    return NextResponse.json({ own: !!process.env.SOLANA_RPC_URL, n: rows.length, ok: rows.filter(row => row.err === null).length, first: rows.at(-1)?.blockTime, last: rows[0]?.blockTime, ms: Date.now() - t, around: rows.filter(row => query.get("near") && row.signature.startsWith(query.get("near")!)).map(row => row) });
  }
  try {
    if (cause) return NextResponse.json({ evidence: await readEvidence(cause), ms: Date.now() - t });
    const out: unknown[] = [];
    for await (const event of traceMoney(id ?? "", Date.now() + 48_000)) out.push([Date.now() - t, event]);
    return NextResponse.json(out);
  } catch (e) { return NextResponse.json({ error: String(e), ms: Date.now() - t }); }
}
