import { createHash } from "node:crypto";
import { mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import type { Delivery } from "./store";
import type { ChangeNotice } from "./change-store";
import { EVM_CHAINS, type EvmChainKey } from "../evm-security";
import type { ExploitNotice } from "./exploit-store";
import { DEFAULT_REMINDER, sameReminder } from "./preferences";

export class MailError extends Error {
  constructor(readonly rejected: boolean) { super("Email delivery is unavailable."); }
}
export interface MonitorMail { to: string; subject: string; text: string; html?: string; key: string }
const logoId = "solshield-wallet-detox-logo";

function appOrigin(origin?: string) {
  // A request Host header must never determine links sent by our verified sender.
  const configured = process.env.SOLSHIELD_DETOX_PUBLIC_ORIGIN;
  const url = new URL(configured || (process.env.SOLSHIELD_DETOX_MAIL_MODE === "preview" ? origin || "http://localhost:3000" : "https://sol-shield.xyz"));
  if (url.username || url.password || url.search || url.hash || url.pathname !== "/" ||
      (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost","127.0.0.1","[::1]"].includes(url.hostname)))) {
    throw new MailError(true);
  }
  return url.origin;
}

export async function deliverMonitorMail(mail: MonitorMail, fetcher: typeof fetch = fetch): Promise<string | undefined> {
  const mode = process.env.SOLSHIELD_DETOX_MAIL_MODE;
  if (mode === "preview" && process.env.NODE_ENV !== "production") {
    const dir = process.env.SOLSHIELD_DETOX_MAIL_DIR;
    if (!dir || !isAbsolute(dir) || dir.startsWith("\\\\") || dir.startsWith("//")) throw new MailError(true);
    const publicTree = /(?:^|[\\/])(?:public|\.next)(?:[\\/]|$)/i;
    if (publicTree.test(dir)) throw new MailError(true);
    await mkdir(dir,{ recursive:true, mode:0o700 });
    if (publicTree.test(await realpath(dir))) throw new MailError(true);
    const name = createHash("sha256").update(mail.key).digest("hex") + ".json";
    // An idempotent, operator-only local mailbox. No external network calls.
    try { await writeFile(join(dir,name),JSON.stringify(mail,null,2),{flag:"wx",mode:0o600}); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error; }
    return;
  }
  const apiKey = process.env.RESEND_API_KEY, from = process.env.SOLSHIELD_DETOX_MAIL_FROM;
  if (mode !== "resend" || !apiKey || !from || /[\r\n]/.test(from)) throw new MailError(true);
  const attachments = mail.html?.includes(`src="cid:${logoId}"`) ? [{
    filename: "solshield-logo.png",
    content_type: "image/png",
    content_id: logoId,
    content: await readFile(join(process.cwd(), "public", "logo.png"), "base64"),
  }] : undefined;
  const response = await fetcher("https://api.resend.com/emails",{
    method:"POST",redirect:"error",signal:AbortSignal.timeout(12_000),
    headers:{Authorization:"Bearer " + apiKey,"Content-Type":"application/json","Idempotency-Key":mail.key},
    body:JSON.stringify({from,to:[mail.to],subject:mail.subject,text:mail.text,html:mail.html,attachments}),
  });
  if (!response.ok) throw new MailError(response.status >= 400 && response.status < 500 && ![408,409].includes(response.status));
  const body = await response.json();
  if (typeof body.id !== "string" || !body.id) throw new MailError(false);
  return body.id;
}

export function sendVerificationEmail(email: string, token: string, origin?: string) {
  const link = appOrigin(origin) + "/wallet-detox/monitor?verify=" + encodeURIComponent(token);
  const subject = "Confirm your SolShield Wallet Detox reminder";
  const intro = "Confirm your email to receive a summary if any monitored permissions are still active at their scheduled review.";
  const expiry = "Open this page and select Confirm email. This link expires in 24 hours.";
  const footer = "If you did not request this reminder, no action is needed.";
  return deliverMonitorMail({to:email,subject,
    text:[intro + " " + expiry, link, footer].join("\n\n"),
    html: renderMail(`<h1 style="font-size:26px;line-height:1.2">${subject}</h1>
    <p>${intro} ${expiry}</p>
    <p><a href="${escapeHtml(link)}" style="color:#2843bb">Open Wallet Detox to confirm</a></p>
    <p>${footer}</p>`),
    key:"detox-verify/" + createHash("sha256").update(token).digest("hex")});
}
type SummaryRow = { wallet: string; network: string; count: number; schedule?: string };

function escapeHtml(text: string) {
  return text.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

function quantity(n: number, singular: string) {
  return `${n} ${singular}${n === 1 ? "" : "s"}`;
}

function renderMail(body: string) {
  return `<!doctype html><html lang="en"><body style="margin:0;background:#f3f5fa;color:#19223a;font:16px/1.5 Arial,sans-serif">
    <div style="max-width:520px;margin:24px auto;padding:24px;background:#fff;border:1px solid #dfe4ed;border-radius:12px">
    <table role="presentation" cellpadding="0" cellspacing="0">
    <tr><td style="padding-right:12px"><img src="cid:${logoId}" width="56" height="56" alt="" style="display:block;border-radius:12px"></td>
    <td style="font-size:16px;font-weight:bold;color:#19223a">SolShield<br><span style="font-size:13px;color:#3852b7">Wallet Detox</span></td></tr>
    </table>
    ${body}</div></body></html>`;
}

// Wallet nicknames and token metadata may contain arbitrary links. Only include the
// validated network and shortened public address in email. Verification stays in the app.
function renderSummary(rows: SummaryRow[], walletCount: number, checkedAt: number, page: string, unsubscribe?: string, custom = false) {
  const total = rows.reduce((n, row) => n + row.count, 0);
  const heading = `${quantity(total, "permission")} still active ${custom ? "at the scheduled review" : "after 30 days"}`;
  const date = new Date(checkedAt).toISOString().slice(0, 10);
  const context = `Checked ${quantity(walletCount, "monitored wallet")} on ${date} (UTC). These permissions were present at the first check and still active at the ${custom ? "scheduled" : "30-day"} review.`;
  const sampleNote = "Local test using sample wallets. You have not been subscribed to reminders.";
  const action = unsubscribe ? "Review permissions" : "Open local Wallet Detox";
  const lines = rows.map(row => `${row.network} · ${row.wallet} · ${quantity(row.count, "active permission")}${row.schedule ? ` · ${row.schedule}` : ""}`);
  const text = [
    ...(unsubscribe ? [] : [sampleNote]), heading, context, lines.join("\n"),
    action + ": " + page, ...(unsubscribe ? ["Stop reminders: " + unsubscribe] : []),
  ].join("\n\n");
  const htmlRows = rows.map(row => `<tr><td style="padding:12px 0;border-bottom:1px solid #dfe4ed"><b>${escapeHtml(row.network)}</b><br>${escapeHtml(row.wallet)}${row.schedule ? `<br>${escapeHtml(row.schedule)}` : ""}</td><td style="text-align:right;border-bottom:1px solid #dfe4ed">${quantity(row.count, "active permission")}</td></tr>`).join("");
  const html = renderMail(`
    ${unsubscribe ? "" : `<p>${sampleNote}</p>`}<h1 style="font-size:26px;line-height:1.2">${heading}</h1>
    <p>${context}</p><table width="100%" cellpadding="0" cellspacing="0" aria-label="Permissions per wallet">${htmlRows}</table>
    <p><a href="${escapeHtml(page)}" style="color:#2843bb">${action}</a></p>
    ${unsubscribe ? `<p style="font-size:13px"><a href="${escapeHtml(unsubscribe)}">Stop reminders</a></p>` : ""}`);
  return { text, html };
}

export function digestMail(delivery: Delivery, origin?: string): MonitorMail {
  const page = appOrigin(origin) + "/wallet-detox/monitor";
  const batch = delivery.batch;
  // An already queued default digest must render identically when retrying delivery.
  const custom = batch.lines.some(line => line.reminder && !sameReminder(line.reminder, DEFAULT_REMINDER));
  const rows = batch.lines.filter(line => line.activeCount > 0).map(line => {
    const { interval, unit, scope } = line.reminder ?? DEFAULT_REMINDER;
    return {
      wallet: line.address.slice(0, 7) + "…" + line.address.slice(-5),
      network: line.network, count: line.activeCount,
      schedule: custom ? `${quantity(interval, unit.slice(0, -1))} · ${scope === "unlimited" ? "Unlimited approvals" : "All approvals"}` : undefined,
    };
  });
  return {
    to: delivery.email, subject: custom ? "Your SolShield wallet permission review" : "Your 30-day SolShield wallet permission review",
    key: "detox-digest/" + batch.id,
    ...renderSummary(rows, batch.lines.length, batch.checkedAt, page, page + "?unsubscribe=" + encodeURIComponent(delivery.unsubscribeToken), custom),
  };
}

export function changeMail(
  recipient: { email: string; unsubscribeToken: string },
  wallet: { address: string; network: string },
  notice: ChangeNotice,
): MonitorMail {
  const page = appOrigin() + "/wallet-detox/monitor";
  const unsubscribe = page + "?unsubscribe=" + encodeURIComponent(recipient.unsubscribeToken);
  const subject = "Wallet Detox detected a new or higher spending permission";
  const title = "A wallet permission changed";
  const address = wallet.address.slice(0, 7) + "…" + wallet.address.slice(-5);
  const observed = new Date(notice.observedAt).toISOString().slice(0, 16).replace("T", " ") + " UTC";
  const context = `At ${observed}, SolShield found a new approval or a higher spending limit on ${wallet.network} · ${address}.`;
  const action = "Select this wallet in Wallet Changes to compare the limits. If you’ve checked again since then, look in History. A permission change alone doesn’t mean funds moved.";
  return {
    to: recipient.email, subject, key: "detox-change/" + notice.id,
    text: [title, context, action, page, "Stop all reminders: " + unsubscribe].join("\n\n"),
    html: renderMail(`<h1 style="font-size:26px;line-height:1.2">${title}</h1>
      <p>${escapeHtml(context)}</p><p>${action}</p>
      <p><a href="${escapeHtml(page)}" style="color:#2843bb">Review Wallet Changes</a></p>
      <p style="font-size:13px"><a href="${escapeHtml(unsubscribe)}">Stop all reminders</a></p>`),
  };
}

export function exploitMail(recipient: { email: string; unsubscribeToken: string }, notice: ExploitNotice): MonitorMail {
  const origin = appOrigin();
  const page = origin + "/wallet-detox";
  const unsubscribe = page + "/monitor?unsubscribe=" + encodeURIComponent(recipient.unsubscribeToken);
  const flaw = notice.lines.some(line => line.flawOnly);
  const title = notice.lines.every(line => line.flawOnly) ? "A contract you approved is not safe" : "A contract you approved was exploited";
  const date = (at: number) => new Date(at).toLocaleDateString("en-US", { dateStyle: "medium", timeZone: "UTC" });
  const observed = `${date(notice.observedAt)}, ${new Date(notice.observedAt).toISOString().slice(11, 16)} UTC`;
  const groups = [...new Set(notice.lines.map(line => line.spender))].map(spender => {
    const lines = notice.lines.filter(line => line.spender === spender);
    return {
      intro: `${lines[0].label} ${lines[0].flawOnly ? "has a flaw that was" : "was"} exploited on ${date(Date.parse(lines[0].reportedOn))}${lines[0].flawOnly ? ", according to its team" : ""}. On ${observed}, it could still move tokens from:`,
      rows: lines.map(line => ({ wallet: `${EVM_CHAINS[line.network as EvmChainKey].name} · ${line.address.slice(0, 7)}…${line.address.slice(-5)}`,
        count: quantity(line.approvals, "active approval") })),
    };
  });
  const steps = `What to do: open Wallet Detox, scan each wallet on its network, and revoke the approval marked as ${flaw ? "exploited or unsafe" : "exploited"}. Revoking needs your wallet signature and a small network fee.`;
  const limits = "This check covers major tokens and the approvals saved in your watchlist. A full scan can find more.";
  const safety = "SolShield never asks for your seed phrase or private key.";
  return {
    to: recipient.email, subject: title, key: "detox-exploit/" + notice.id,
    text: [title, ...groups.flatMap(g => [g.intro, g.rows.map(row => `${row.wallet} · ${row.count}`).join("\n")]),
      steps, limits, "Open Wallet Detox: " + page, safety, "Stop all reminders: " + unsubscribe].join("\n\n"),
    html: renderMail(`<h1 style="font-size:26px;line-height:1.2">${title}</h1>
      ${groups.map(g => `<p>${escapeHtml(g.intro)}</p><table width="100%" cellpadding="0" cellspacing="0" aria-label="Affected wallets">${
        g.rows.map(row => `<tr><td style="padding:12px 0;border-bottom:1px solid #dfe4ed"><b>${escapeHtml(row.wallet)}</b></td><td style="text-align:right;border-bottom:1px solid #dfe4ed;color:#b3261e">${row.count}</td></tr>`).join("")}</table>`).join("")}
      <p>${steps}</p>
      <p><a href="${escapeHtml(page)}" style="display:inline-block;padding:12px 18px;border-radius:8px;background:#2843bb;color:#fff;text-decoration:none">Open Wallet Detox</a></p>
      <p style="font-size:14px">${limits}</p>
      <p style="font-size:14px">${safety}</p>
      <p style="font-size:13px"><a href="${escapeHtml(unsubscribe)}">Stop all reminders</a></p>`),
  };
}

export function sampleDigestMail(recipient: string, date: string, localOrigin: string): MonitorMail {
  const url = new URL(localOrigin);
  if (url.protocol !== "http:" || !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) || url.origin !== localOrigin) {
    throw new Error("A local Wallet Detox origin is required for the test.");
  }
  const rows = [{ network: "Base", wallet: "Sample wallet A", count: 2 }, { network: "Solana", wallet: "Sample wallet B", count: 1 }];
  return {
    to: recipient, subject: "[Test] Your 30-day SolShield wallet permission review",
    key: "detox-sample/branded/" + createHash("sha256").update(date + "/" + recipient.toLowerCase()).digest("hex"),
    ...renderSummary(rows, rows.length, Date.parse(date + "T00:00:00Z"), url.origin + "/wallet-detox/monitor"),
  };
}
