import { runBuildCheckInvestigation } from "../src/lib/buildcheck/orchestrator";
import { isValidBuildCheckReportId, MAX_REDIS_REPORT_BYTES } from "../src/lib/buildcheck/report-store";
import type { BuildCheckReport } from "../src/lib/buildcheck/types";
import { readPublicBody } from "../src/lib/buildcheck/url-safety";
import { formatTxAutopsyXReply, runUniversalTxAutopsy } from "../src/lib/tx-autopsy";
import { prepareBabyReply, renderBabyCard } from "./x-baby-card";
import { planBabyRequest, prepareXReportReply, resolveRequestedTarget, type ContractAmbiguity, type XBotAuthConfig, type XMentionItem, type XReportReplyMode } from "./x-client";
import { renderEvidenceCardPng, renderXCardPng } from "./card-renderer";
import { extractTxAutopsyRequestFromMention } from "./tx-autopsy-parser";

export async function renderStandardCard(report: BuildCheckReport, config: XBotAuthConfig, mode: XReportReplyMode) {
  const assets = { botHandle: config.botHandle, appPublicUrl: config.appPublicUrl };
  if (mode !== "card-link") {
    try { return (await renderEvidenceCardPng(report, undefined, assets)).pngBuffer; }
    catch { console.warn("[Evidence Card] Switching to the browser-independent evidence renderer."); }
  }
  return renderXCardPng(report, assets);
}

type Scan = Exclude<Awaited<ReturnType<typeof resolveRequestedTarget>>, ContractAmbiguity | null>;
type XRequest =
  | { kind: "tx-autopsy"; txHash: string; chain?: string }
  | { kind: "scan"; baby: boolean; scan: Scan }
  | { kind: "report"; reportId: string }
  | (ContractAmbiguity & { baby: boolean })
  | { kind: "needs-target"; reason: "missing-context" | "unresolved" };

export async function resolveXRequest(mention: XMentionItem, config: XBotAuthConfig, botUserId: string, resolve = resolveRequestedTarget): Promise<XRequest | null> {
  const txReq = extractTxAutopsyRequestFromMention(mention);
  if (txReq) return { kind: "tx-autopsy", txHash: txReq.txHash, chain: txReq.chain };
  const baby = planBabyRequest(mention, config.botHandle, botUserId);
  if (baby?.kind === "report") return baby;
  if (baby?.kind === "needs-target") return { kind: "needs-target", reason: "missing-context" };
  const scan = await resolve(baby?.mention ?? mention, config, botUserId);
  if (scan) return "kind" in scan ? { ...scan, baby: !!baby } : { kind: "scan", scan, baby: !!baby };
  return baby ? { kind: "needs-target", reason: "unresolved" } : null;
}

// The published archive is authoritative for the version people can open.
// Never re-run a scan or extend its lifetime while explaining an existing card.
export async function readPublishedXReport(id: string, appPublicUrl: string, read = fetch): Promise<BuildCheckReport | null> {
  if (!isValidBuildCheckReportId(id)) throw new Error("Invalid report ID.");
  const endpoint = new URL("/api/buildcheck/report", appPublicUrl);
  endpoint.searchParams.set("id", id);
  const secret = process.env.SOLSHIELD_API_SECRET?.trim();
  const response = await read(endpoint, { redirect: "error", signal: AbortSignal.timeout(12000),
    headers: secret ? { "x-solshield-api-key": secret } : undefined });
  if (response.status === 404 || response.status === 410) { await response.body?.cancel(); return null; }
  if (!response.ok) { await response.body?.cancel(); throw new Error("BuildCheck archive returned HTTP " + response.status); }
  const { ok, report } = JSON.parse((await readPublicBody(response, MAX_REDIS_REPORT_BYTES + 16384)).toString("utf8"));
  if (report?.shareable === false) return null;
  if (!ok || report?.id !== id || typeof report.createdAt !== "string" || !report.target?.kind ||
      !Array.isArray(report.claimsVsProof) || !Array.isArray(report.browser?.stops)) throw new Error("Invalid BuildCheck archive response.");
  return report;
}

type ReplyOutput = {
  report?: BuildCheckReport; fresh: boolean; needsPermalink: boolean; card?: Buffer;
  reply: { shortText: string; longText?: string };
};

const services = {
  investigate: runBuildCheckInvestigation,
  readPublished: readPublishedXReport,
  renderStandard: renderStandardCard,
  renderBaby: renderBabyCard,
  traceTx: runUniversalTxAutopsy,
};

export async function buildXReplyOutput(request: XRequest, config: XBotAuthConfig, mode: XReportReplyMode, io = services): Promise<ReplyOutput | null> {
  const example = "@" + config.botHandle + " baby <contract address>";
  const guidance = (text: string): ReplyOutput => ({ fresh: false, needsPermalink: false, reply: { shortText: text } });
  if (request.kind === "tx-autopsy") {
    const autopsy = await io.traceTx(request.txHash, { chain: request.chain });
    if (!autopsy) {
      return guidance(
        `Could not locate tx ${request.txHash.slice(0, 10)}... on supported EVM chains or finalized Solana mainnet. Run a manual check at ${config.appPublicUrl.replace(/\/+$/, "")}/wallet-incident`
      );
    }
    return {
      fresh: false,
      needsPermalink: false,
      reply: formatTxAutopsyXReply(autopsy, config.appPublicUrl),
    };
  }
  if (request.kind === "needs-target") {
    const command = "@" + config.botHandle + " baby";
    return guidance(request.reason === "unresolved"
      ? "I couldn't verify which token to explain. Send “" + command + "” followed by its token address, or reply to its BuildCheck card with “" + command + "”."
      : "Which project? Reply to the project's post or its BuildCheck card with “" + command + "”. In a new post, type “" + command + "” followed by the project's X handle or token address.");
  }
  if (request.kind === "ambiguous") {
    const intro = request.more ? "Multiple CAs found. First two:" : "Two CAs found:";
    const choices = request.candidates.map(item => item.source + " · " + item.address).join("\n");
    return guidance(intro + "\n" + choices + "\n\nReply @" + config.botHandle + (request.baby ? " baby" : " scan") + " <CA> to choose.");
  }
  const fresh = request.kind === "scan";
  const report = request.kind === "report" ? await io.readPublished(request.reportId, config.appPublicUrl)
    : await io.investigate(request.scan.target, { enableBrowser: true, supplementaryContext: {
      extraText: request.scan.extraText, contractOrigin: request.scan.contractOrigin, websiteOnly: request.scan.source === "project website",
    } });
  if (!report) return guidance("That saved report is no longer available. To run a fresh check, send " + example + ".");
  if (report.shareable === false) return null;
  const baby = request.kind === "report" || request.baby;
  return { report, fresh, needsPermalink: baby || mode === "card-link",
    card: baby ? await io.renderBaby(report, config.botHandle) : await io.renderStandard(report, config, mode),
    reply: baby ? prepareBabyReply(report, config.appPublicUrl) : prepareXReportReply(report, config, mode) };
}
