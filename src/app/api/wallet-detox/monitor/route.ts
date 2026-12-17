import { NextRequest, NextResponse } from "next/server";
import { guardApiRoute } from "@/lib/api-guard";
import { JsonBodyTooLargeError, readBoundedJsonObject } from "@/lib/bounded-json";
import {
  DetoxAuthError, SESSION_COOKIE, endHolderSession, issueHolderChallenge,
  openHolderSession, readHolderSession,
} from "@/lib/detox-monitor/auth";
import { monitorWalletLimit } from "@/lib/detox-monitor/eligibility";
import { ChangeError, claimManual, loadChanges, release, saveScan, toggleChangeAlerts } from "@/lib/detox-monitor/change-store";
import { sendVerificationEmail } from "@/lib/detox-monitor/mail";
import { normalizeWatchTarget, scanChanges, snapshotPermissions } from "@/lib/detox-monitor/permissions";
import { FREE_MONITOR_LIMIT, parseReminderPreferences, reminderDueAt } from "@/lib/detox-monitor/preferences";
import { detoxStore, MonitorStoreError } from "@/lib/detox-monitor/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const privateHeaders = { "Cache-Control": "private, no-store", Vary: "Cookie", "Referrer-Policy": "no-referrer" };
const ok = (data: Record<string, unknown> = {}) => NextResponse.json({ ok: true, ...data }, { headers: privateHeaders });
const fail = (status: number, code: string, error: string) =>
  NextResponse.json({ ok: false, code, error }, { status, headers: privateHeaders });

const emptyWatchlist = { holder: null, wallets: [], limit: FREE_MONITOR_LIMIT };
const anonymous = { ...emptyWatchlist, email: null, emailVerified: false };
const loginRequired = () => fail(401, "session_required", "Sign in with your Solana wallet.");
const text = (data: Record<string, unknown>, name: string) =>
  typeof data[name] === "string" ? data[name].trim() : "";

// Bind both message signatures and email links to the server's chosen public origin.
// Only a local development server may derive it from the incoming loopback request.
function trustedOrigin(req: NextRequest): string | undefined {
  const site = process.env.SOLSHIELD_DETOX_PUBLIC_ORIGIN?.trim();
  const url = new URL(req.url);
  const loopback = (host: string) => ["localhost", "127.0.0.1", "[::1]"].includes(host);
  if (site) {
    const configured = new URL(site);
    if (configured.username || configured.password || configured.search || configured.hash || configured.pathname !== "/") return;
    if (configured.protocol === "https:" || (configured.protocol === "http:" && loopback(configured.hostname))) return configured.origin;
    return;
  }
  if (process.env.NODE_ENV !== "production" && loopback(url.hostname)) {
    // Next.js can canonicalize 127.0.0.1 to localhost internally. Use the local browser's
    // actual origin for its signature, allowing only loopback on the same port.
    const candidate = req.headers.get("origin");
    if (candidate) {
      try {
        const client = new URL(candidate);
        if (loopback(client.hostname) && client.port === url.port && client.protocol === url.protocol) return client.origin;
      } catch { return; }
    }
    return url.origin;
  }
}

function problem(error: unknown) {
  if (error instanceof ChangeError) {
    const messages = {
      wallet_missing: "Wallet not found.",
      wallet_limit: "This wallet is paused.",
      changes_busy: "A check is running or just finished. Please wait a minute.",
      changes_conflict: "The review has changed or ended. Refresh and try again.",
      verify_required: "Verify an email for this watchlist first.",
    };
    return fail(error.code === "wallet_missing" ? 404 : 409, error.code, messages[error.code]);
  }
  if (error instanceof DetoxAuthError || error instanceof MonitorStoreError) {
    return fail(error.status, "monitor_error", error.message);
  }
  return fail(503, "monitor_unavailable", "The monitor is temporarily unavailable. Please try again.");
}

function setSession(response: NextResponse, token: string, origin: string) {
  response.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true, secure: origin.startsWith("https:"), sameSite: "strict", path: "/api/wallet-detox/monitor",
    maxAge: token ? 12 * 60 * 60 : 0,
  });
  return response;
}

export async function GET(req: NextRequest) {
  try {
    const terminal = req.nextUrl.searchParams.get("view") === "terminal";
    const guest = terminal ? emptyWatchlist : anonymous;
    const token = req.cookies.get(SESSION_COOKIE)?.value;
    if (!token) return ok(guest);
    const store = await detoxStore();
    const holder = await readHolderSession(store.db, token);
    if (!holder) return ok(guest);
    const limit = await monitorWalletLimit(holder);
    const data = terminal ? { wallets: await store.terminalWallets(holder) } : await store.dashboard(holder);
    const activeIds = await store.activeWalletIds(holder, limit);
    const changes = terminal ? null : await loadChanges(store.db, holder, activeIds, limit);
    return ok({ ...data, holder, limit, wallets: data.wallets.map(w => ({
      ...w, paused: !activeIds.has(w.id), changes: changes?.get(w.id),
    })) });
  } catch (error) { return problem(error); }
}

export async function POST(req: NextRequest) {
  try {
    const origin = trustedOrigin(req);
    if (!origin || req.headers.get("origin") !== origin || req.headers.get("sec-fetch-site") === "cross-site") {
      return fail(403, "origin", "Open Wallet Detox on its original site and retry.");
    }
    const guard = await guardApiRoute(req, { profile: "web-tool", kind: "fresh", consumeDailyBudget: false });
    if (!guard.ok) return fail(guard.status, "request_denied", guard.error);
    if (req.headers.get("content-type")?.split(";")[0].trim() !== "application/json") {
      return fail(415, "content_type", "Send a JSON request.");
    }
    let data;
    try { data = await readBoundedJsonObject(req, 4096); }
    catch (error) { return fail(error instanceof JsonBodyTooLargeError ? 413 : 400, "invalid_body", "Invalid request body."); }

    const store = await detoxStore();
    const action = text(data, "action");
    const session = req.cookies.get(SESSION_COOKIE)?.value ?? "";
    if (action === "challenge") return ok(await issueHolderChallenge(store.db, text(data, "holder"), origin));
    if (action === "login") {
      const holder = text(data, "holder");
      const token = await openHolderSession(store.db, { holder, origin,
        nonce: text(data, "nonce"), signature: text(data, "signature") });
      if (session) await endHolderSession(store.db, session);
      return setSession(ok(), token, origin);
    }
    if (action === "logout") {
      if (session) await endHolderSession(store.db, session);
      return setSession(ok(), "", origin);
    }
    if (action === "verify-email" || action === "unsubscribe") {
      const token = text(data, "token");
      const used = action === "verify-email" ? await store.verifyEmail(token) : await store.unsubscribe(token);
      return used ? ok() : fail(400, "invalid_link", "This link has expired or has already been used.");
    }
    const holder = await readHolderSession(store.db, session);
    if (!holder) return loginRequired();
    if (action === "remove-email") { await store.removeEmail(holder); return ok(); }
    if (action === "remove-wallet") {
      return await store.removeWallet(holder, text(data, "id")) ? ok() : fail(404, "wallet_missing", "Wallet not found.");
    }
    if (action === "check-changes" || action === "change-alerts") {
      const id = text(data, "id");
      if (!id || (action === "change-alerts" && typeof data.enabled !== "boolean")) {
        return fail(400, "invalid_body", "Choose a watched wallet and a valid alert setting.");
      }
      const limit = await monitorWalletLimit(holder);
      if (action === "change-alerts") {
        await toggleChangeAlerts(store.db, holder, id, data.enabled === true, limit, Date.now());
        return ok();
      }
      const job = await claimManual(store.db, holder, id, limit, Date.now());
      try {
        const current = await scanChanges({ network: job.network, address: job.address }, job.previous);
        if (await readHolderSession(store.db, session) !== holder) {
          await release(store.db, job, null);
          return loginRequired();
        }
        await saveScan(store.db, job, current, limit, Date.now(), false);
        return ok();
      } catch (error) {
        await release(store.db, job, null);
        if (error instanceof ChangeError) throw error;
        return fail(503, "changes_unavailable", "Could not confirm the current permissions. Your last check was kept.");
      }
    }
    if (action !== "add-wallet" && action !== "update-reminder" && action !== "set-email") {
      return fail(400, "action", "Unknown monitor action.");
    }

    if (action === "set-email") {
      const email = text(data, "email");
      if (email.length > 254 || !/^[^\s@<>(),;:]+@[^\s@<>(),;:]+\.[^\s@<>(),;:]+$/.test(email)) {
        return fail(400, "email", "Enter a valid email address.");
      }
      const request = await store.requestEmail(holder, email);
      if (request) {
        try { await sendVerificationEmail(email, request.token, origin); }
        catch {
          await store.cancelEmailRequest(holder, request.token);
          return fail(503, "email_unavailable", "The verification email could not be sent. Please try again.");
        }
      }
      return ok({ verificationSent: Boolean(request) });
    }

    const reminder = parseReminderPreferences(data.reminder);
    if (!reminder || (action === "update-reminder" && data.reminder === undefined) || reminderDueAt(reminder, Date.now()) === null) {
      return fail(400, "invalid_reminder", "Choose a positive whole number of days, weeks, or months.");
    }
    const limit = await monitorWalletLimit(holder);
    const { wallets } = await store.dashboard(holder);
    if (action === "update-reminder") {
      const previous = wallets.find(wallet => wallet.id === text(data, "id"));
      if (!previous) return fail(404, "wallet_missing", "Wallet not found.");
      if (!(await store.activeWalletIds(holder,limit)).has(previous.id)) return fail(409,"wallet_limit","This wallet is paused.");
      const conflict = () => fail(409, "reminder_conflict", "The wallet review changed or is being sent. Refresh before editing.");
      if (previous.reviewedAt !== null) return conflict();
      const permissions = previous.reminder.scope === reminder.scope ? undefined : await snapshotPermissions({ ...previous, reminder });
      if (await readHolderSession(store.db, session) !== holder) return loginRequired();
      return await store.updateWalletReminder(holder, previous, reminder, permissions) ? ok() : conflict();
    }
    let target;
    try { target = normalizeWatchTarget(text(data, "network"), text(data, "address")); }
    catch { return fail(400, "wallet", "Choose a supported network and enter a valid wallet address."); }
    const label = text(data, "label");
    if (label.length > 64 || /[\u0000-\u001f\u007f]/.test(label)) return fail(400, "label", "Use a label of up to 64 characters.");
    if (wallets.some(w => w.network === target.network && w.address === target.address)) return fail(409, "duplicate", "This wallet is already monitored.");
    if (wallets.length >= limit) return fail(409, "wallet_limit", `You can monitor up to ${limit} wallets.`);
    const permissions = await snapshotPermissions({ ...target, reminder });
    if (await readHolderSession(store.db, session) !== holder) return loginRequired();
    const wallet = await store.addWallet(holder, { ...target, label }, permissions, Date.now(), reminder, limit);
    return ok({ wallet });
  } catch (error) { return problem(error); }
}
