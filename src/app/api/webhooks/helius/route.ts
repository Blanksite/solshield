import { after } from "next/server";
import { readBoundedJson } from "./read";
import { runChangeCheck } from "@/lib/detox-monitor/change-worker";
import { detoxStore } from "@/lib/detox-monitor/store";
import { authorizedWebhook, wakeWallets, webhookAddresses } from "@/lib/detox-monitor/webhook";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  if (!authorizedWebhook(req.headers.get("authorization"), process.env.HELIUS_WEBHOOK_SECRET)) {
    return Response.json({ ok: false }, { status: 401 });
  }
  let payload: unknown;
  try { payload = await readBoundedJson(req); }
  catch { return Response.json({ ok: false }, { status: 400 }); }

  try {
    const store = await detoxStore();
    const woken = await wakeWallets(store.db, webhookAddresses(payload), Date.now());
    const mailReady = process.env.SOLSHIELD_DETOX_MAIL_MODE === "resend" && process.env.RESEND_API_KEY && process.env.SOLSHIELD_DETOX_MAIL_FROM;
    if (woken && mailReady) {
      after(async () => {
        const deadline = Date.now() + 40_000;
        try { while (Date.now() < deadline && await runChangeCheck(store)); }
        catch { console.error("Helius webhook could not finish the wallet check."); }
      });
    }
    return Response.json({ ok: true, woken });
  } catch {
    console.error("Helius webhook could not open Wallet Detox storage.");
    return Response.json({ ok: false }, { status: 503 });
  }
}
