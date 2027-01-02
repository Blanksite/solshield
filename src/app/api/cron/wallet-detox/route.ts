import { timingSafeEqual } from "node:crypto";
import { runChangeCheck } from "@/lib/detox-monitor/change-worker";
import { runExploitCheck } from "@/lib/detox-monitor/exploit-worker";
import { recheckPermissions } from "@/lib/detox-monitor/permissions";
import { detoxStore } from "@/lib/detox-monitor/store";
import { syncWebhookAddresses } from "@/lib/detox-monitor/webhook";
import { runDetoxReview, sendDigest } from "@/lib/detox-monitor/worker";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

function authorized(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const expected = Buffer.from("Bearer " + secret);
  const token = Buffer.from(req.headers.get("authorization") ?? "");
  return expected.length === token.length && timingSafeEqual(expected, token);
}

export async function GET(req: Request) {
  if (!authorized(req)) return Response.json({ ok: false }, { status: 401 });
  if (process.env.SOLSHIELD_DETOX_MAIL_MODE !== "resend" || !process.env.RESEND_API_KEY || !process.env.SOLSHIELD_DETOX_MAIL_FROM) {
    return Response.json({ ok: false }, { status: 503 });
  }

  try {
    const store = await detoxStore();
    // A failed sync must not stop the scheduled reviews.
    await syncWebhookAddresses(store.db).catch(() => console.error("Helius webhook address sync failed."));
    const deadline = Date.now() + 180_000;
    const services = { check: recheckPermissions, send: sendDigest, now: Date.now };
    let processed = 0;
    // Exploit warnings are urgent, so they go first. They also need the email address,
    // which is removed once the last scheduled review is done.
    const exploitDeadline = Date.now() + 90_000;
    while (Date.now() < exploitDeadline && await runExploitCheck(store)) processed += 1;
    // Give the last cohort time to finish before Vercel's execution limit.
    while (Date.now() < deadline && (await runDetoxReview(store, services) || await runChangeCheck(store))) {
      processed += 1;
    }
    return Response.json({ ok: true, processed }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    console.error("Wallet Detox could not open storage or complete the scheduled review.");
    return Response.json({ ok: false }, { status: 503 });
  }
}
