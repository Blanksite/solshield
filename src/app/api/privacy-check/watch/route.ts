import { NextRequest, NextResponse } from "next/server";
import { createHash, randomBytes } from "node:crypto";
import bs58 from "bs58";
import { guardApiRoute, buildGuardErrorResponse } from "../../../../lib/api-guard";
import { JsonBodyTooLargeError, readBoundedJsonObject } from "../../../../lib/bounded-json";
import { finalizedSlot } from "../../../../lib/privacy-watch";
import { watchStore, PUBLIC_WATCH_LIFETIME, WATCH_LIFETIME } from "../../../../lib/privacy-watch-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const cookie = "solshield_privacy_watch";
const cookiePath = "/api/privacy-check/watch";
const headers = { "Cache-Control": "private, no-store" };
function idOf(token: string) { return createHash("sha256").update(token).digest("hex"); }
function tokenOf(req: NextRequest) {
  const value = req.cookies.get(cookie)?.value;
  return value && /^[a-f0-9]{64}$/.test(value) ? value : null;
}
const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers });
const unavailable = () => json({error:"Privacy Watch is temporarily unavailable."},503);

export async function GET(req: NextRequest) {
  const guard = await guardApiRoute(req, {profile:"web-tool",kind:"read"});
  if (!guard.ok) return buildGuardErrorResponse(guard);
  if (!process.env.PRIVACY_WATCH_DB?.trim()) {
    return json({ mode: "browser", watch: null, workerOnline: false });
  }
  try {
    const store = watchStore(), token = tokenOf(req);
    return json({ watch: token ? store.view(idOf(token)) : null, workerOnline: store.online() });
  } catch { return unavailable(); }
}

export async function POST(req: NextRequest) {
  const guard = await guardApiRoute(req, {profile:"web-tool",kind:"fresh"});
  if (!guard.ok) return buildGuardErrorResponse(guard);
  if (!process.env.PRIVACY_WATCH_DB?.trim()) {
    return json({ mode: "browser", error: "Open Privacy Watch to manage this watch in your browser." }, 409);
  }
  let input: Record<string,unknown>;
  try { input = await readBoundedJsonObject(req, 1024); }
  catch (e) { return json({error:"Invalid request."},e instanceof JsonBodyTooLargeError ? 413 : 400); }
  const current = tokenOf(req);
  try {
    const store = watchStore();
    if (input.action === "start") {
      const address = typeof input.address === "string" ? input.address.trim() : "";
      if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address) || bs58.decode(address).length !== 32) return json({error:"Enter a valid public Solana address."},400);
      if (!store.online()) return unavailable();
      const token = current ?? randomBytes(32).toString("hex");
      const admission = { clientIp: guard.clientIp, operator: guard.authMode === "api-key" };
      if (!admission.operator && guard.clientIp === "unknown") return unavailable();
      if (!store.register(idOf(token),address,await finalizedSlot(),admission)) {
        return json({error:"Watch capacity has been reached for this network or the service. Try again later."},429);
      }
      const res = json({ watch:store.view(idOf(token)), workerOnline:store.online() });
      res.cookies.set(cookie,token,{httpOnly:true,sameSite:"strict",secure:req.nextUrl.protocol==="https:" || req.headers.get("x-forwarded-proto")==="https",
        path:cookiePath,maxAge:(admission.operator ? WATCH_LIFETIME : PUBLIC_WATCH_LIFETIME)/1000});
      return res;
    }
    if (!current) return json({error:"Start a watch first."},404);
    const id = idOf(current);
    if (input.action === "stop") {
      store.stop(id);
      const res = json({watch:null,workerOnline:store.online()});
      res.cookies.set(cookie,"",{path:cookiePath,maxAge:0});
      return res;
    }
    if (input.action === "alerts" && typeof input.enabled === "boolean" && typeof input.address === "string") {
      const device = store.subscription(id);
      if (!device || device.address !== input.address) return json({error:"This watch has changed. Refresh and try again."},409);
      const from = input.enabled ? device.alerts_from ?? await finalizedSlot() : null;
      if (!store.setAlerts(id,device.address,from)) return json({error:"This watch has expired."},409);
      return json({watch:store.view(id),workerOnline:store.online()});
    }
    return json({error:"Unknown watch action."},400);
  } catch { return unavailable(); }
}
