import { createHash } from "node:crypto";
import { mkdir, open } from "node:fs/promises";
import { join } from "node:path";
import { deliverMonitorMail, sampleDigestMail } from "../src/lib/detox-monitor/mail";

/** Local operator tool. It never creates a subscription or advances the review worker. */
async function main() {
  const [mode, recipient, ...extra] = process.argv.slice(2);
  if (!["--preview", "--send"].includes(mode) || !recipient || extra.length ||
      recipient.length > 254 || !/^[^\s@<>,;:()\[\]\\"]+@[^\s@<>,;:()\[\]\\"]+\.[^\s@<>,;:()\[\]\\"]+$/.test(recipient)) {
    throw new Error("Use --preview or --send followed by one recipient address.");
  }
  const date = new Date().toISOString().slice(0, 10);
  const mail = sampleDigestMail(recipient, date, process.env.SOLSHIELD_DETOX_PUBLIC_ORIGIN || "http://127.0.0.1:4877");
  if (mode === "--preview") {
    console.log(mail.subject + "\n\n" + mail.text);
    return;
  }
  const sender = process.env.SOLSHIELD_DETOX_MAIL_FROM?.trim();
  if (process.env.SOLSHIELD_DETOX_MAIL_MODE !== "resend" || !process.env.RESEND_API_KEY || !sender) {
    throw new Error("Set the local Resend sending key, sender and mail mode before sending.");
  }
  const senderAddress = sender.match(/<([^<>]+)>$/)?.[1] ?? sender;
  const senderId = createHash("sha256").update(senderAddress.toLowerCase()).digest("hex").slice(0, 24);
  if (senderAddress.toLowerCase() !== "onboarding@resend.dev") {
    mail.key += "/" + senderId;
  }
  const dir = join(process.cwd(), "worker", "out", "detox-test-receipts");
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const path = join(dir, createHash("sha256").update(mail.key).digest("hex") + ".json");
  // Reserve this sender, recipient and date before contacting the provider.
  const file = await open(path, "wx", 0o600).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "EEXIST") throw new Error("A test from this sender was already attempted for this recipient today. Check its receipt before retrying.");
    throw error;
  });
  try {
    const id = await deliverMonitorMail(mail);
    if (!id) throw new Error("Resend did not return an email ID.");
    await file.writeFile(JSON.stringify({ date, id, status: "accepted" }) + "\n");
    console.log("Resend accepted one test message. Email ID: " + id);
  } finally {
    await file.close();
  }
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : "The local email test failed.");
  process.exitCode = 1;
});
