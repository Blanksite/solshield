import { observedPublicMintReport } from "./browser-receipts";
import type { BuildCheckReport, ClaimInvestigation, InvestigationStatus } from "./types";
import { readPublicBody, requestPublicHttp } from "./url-safety";

const samples = [
  { label: "Wrapped SOL", mint: "So11111111111111111111111111111111111111112" },
  { label: "USDC", mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v" },
];
const tokenProgram = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const rpcUrl = "https://api.mainnet-beta.solana.com";
const invalidMint = "not-a-solana-mint";
const addressPattern = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
type Step = ClaimInvestigation["steps"][number];
type Lookup = (url: string, init: RequestInit) => Promise<Response>;
interface Options { signal?: AbortSignal; request?: Lookup }

function object(value: unknown): Record<string, unknown> | undefined {
  if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
}

function projectTemplate(report: BuildCheckReport): URL | undefined {
  const host = (report.target.kind === "website" ? report.target.hostname : report.domain?.hostname)?.toLowerCase();
  if (!host) return;
  if (["rugcheck.xyz", "www.rugcheck.xyz", "api.rugcheck.xyz"].includes(host)) {
    // A token's metadata can point to its RugCheck page. That does not make the token project a scanner.
    if (report.target.kind !== "website") return;
    return new URL("https://api.rugcheck.xyz/v1/tokens/:value/report");
  }
  if (host === "sol-shield.xyz" || host.endsWith(".sol-shield.xyz")) return;
  // Saved reports keep the navigation log even after transient response payloads are removed.
  for (const row of report.browser?.navigationLog ?? []) {
    if (row.outcome !== "opened" || row.transport !== "chromium" || !["input", "linked-product", "linked-site"].includes(row.source)) continue;
    let page: URL;
    try { page = new URL(row.target); } catch { continue; }
    if (page.hostname.replace(/^www\./, "") !== host.replace(/^www\./, "")) continue;
    for (const receipt of row.responses ?? []) {
      const url = observedPublicMintReport(receipt, page.origin);
      if (url) return url;
    }
  }
}

async function jsonBody(response: Response, limit: number) {
  if (!/(?:application\/json|\+json)(?:[\s;]|$)/i.test(response.headers.get("content-type") ?? "")) {
    await response.body?.cancel();
    return;
  }
  return object(JSON.parse((await readPublicBody(response, limit)).toString("utf8")));
}

function mintFacts(info: Record<string, unknown> | undefined) {
  const decimals = info?.decimals;
  const authority = info?.mintAuthority;
  if (typeof decimals !== "number" || !Number.isInteger(decimals) || decimals < 0 || decimals > 255 ||
    !(authority === null || (typeof authority === "string" && addressPattern.test(authority)))) return;
  return { decimals, authority };
}
type MintFacts = NonNullable<ReturnType<typeof mintFacts>>;

async function referenceFacts(request: Lookup, signal: AbortSignal) {
  const response = await request(rpcUrl, {
    method: "POST", signal, headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getMultipleAccounts",
      params: [samples.map(sample => sample.mint), { encoding: "jsonParsed", commitment: "finalized" }] }),
  });
  if (!response.ok) { await response.body?.cancel(); throw new Error("RPC unavailable"); }
  const data = await jsonBody(response, 32_768);
  const result = object(data?.result);
  const slot = object(result?.context)?.slot;
  if (!Number.isSafeInteger(slot) || Number(slot) <= 0 || !Array.isArray(result?.value) || result.value.length !== samples.length) {
    throw new Error("No finalized reference");
  }
  const facts = result.value.map((value: unknown) => {
    const account = object(value);
    const parsed = object(object(account?.data)?.parsed);
    const facts = mintFacts(object(parsed?.info));
    if (account?.executable !== false || account?.owner !== tokenProgram || parsed?.type !== "mint" || !facts) throw new Error("Invalid reference");
    return facts;
  });
  if (facts[0].decimals === facts[1].decimals && facts[0].authority === facts[1].authority) throw new Error("Samples indistinguishable");
  return { facts, slot };
}

async function readReport(request: Lookup, url: string, signal: AbortSignal) {
  const response = await request(url, { method: "GET", signal, cache: "no-store", headers: { accept: "application/json", "cache-control": "no-cache" } });
  return { status: response.status, body: await jsonBody(response, 2_097_152) };
}

function evaluateMint(result: Awaited<ReturnType<typeof readReport>>, mint: string, expected: MintFacts): Pick<Step, "status" | "detail"> {
  if (result.status !== 200) return { status: "unavailable", detail: `The report returned HTTP ${result.status}.` };
  const { body } = result;
  const id = body?.mint;
  const program = body?.tokenProgram;
  if (typeof id !== "string" || !addressPattern.test(id) || typeof program !== "string" || !addressPattern.test(program)) {
    return { status: "unverified", detail: "The response did not identify the mint and its token program in a supported report format." };
  }
  if (id !== mint) return { status: "contradicted", detail: "The report identified a different mint than the one submitted." };
  if (program !== tokenProgram) return { status: "contradicted", detail: "The reported token program differed from the finalized mint account." };
  const facts = mintFacts(object(body?.token));
  if (!facts) return { status: "partial", detail: "The mint and token program matched. The report omitted readable decimals or an explicit mint authority." };
  if (facts.decimals !== expected.decimals) return {
    status: "contradicted", detail: `The scanner reported ${facts.decimals} decimals. The finalized account had ${expected.decimals}.`,
  };
  if (facts.authority !== expected.authority) return {
    status: "contradicted", detail: `Reported mint authority: ${facts.authority ?? "none"}. Finalized account: ${expected.authority ?? "none"}.`,
  };
  return { status: "verified", detail: `Mint, SPL program, ${facts.decimals} decimals and ${facts.authority === null ? "no mint authority" : "the mint-authority address"} matched the finalized account.` };
}

function evaluateControl(result: Awaited<ReturnType<typeof readReport>>): Pick<Step, "status" | "detail"> {
  const { status, body } = result;
  const error = body?.error ?? body?.message;
  const message = typeof error === "string" ? error : object(error)?.message;
  const rejectsInput = typeof message === "string" && /mint|address|public\s*key|pubkey|base58/i.test(message) &&
    /invalid|malformed|not a valid|not found|unable to decode|wrong size|invalid length/i.test(message);
  if ([200, 400, 404, 422].includes(status) && rejectsInput && !body?.mint) {
    return { status: "verified", detail: `The scanner explicitly rejected the malformed mint (HTTP ${status}).` };
  }
  if (status === 200 && typeof body?.mint === "string" && mintFacts(object(body?.token))) {
    return { status: "contradicted", detail: "The scanner returned a populated mint report for the malformed input." };
  }
  return { status: status >= 500 || [401, 403, 429].includes(status) ? "unavailable" : "unverified",
    detail: `HTTP ${status} did not establish how the scanner handles a malformed mint.` };
}

/** Inspect only public Solana report lookups previously observed on the project or documented by RugCheck. */
export async function checkScannerClaim(report: BuildCheckReport, options: Options = {}): Promise<ClaimInvestigation> {
  const checkedAt = new Date().toISOString();
  const steps: Step[] = [];
  const finish = (status: InvestigationStatus, summary: string): ClaimInvestigation => ({ claim: "scanner", status, summary, checkedAt, steps });
  const template = projectTemplate(report);
  if (!template) return finish("unsupported", "No supported public, read-only Solana mint-report lookup was identified for this project.");
  const deadline = AbortSignal.timeout(9_000);
  const signal = options.signal ? AbortSignal.any([deadline, options.signal]) : deadline;
  const request = options.request ?? requestPublicHttp;
  let reference: Awaited<ReturnType<typeof referenceFacts>>;
  try {
    signal.throwIfAborted();
    reference = await referenceFacts(request, signal);
  } catch {
    return finish("unavailable", "Could not independently read both finalized mint accounts within the check window.");
  }
  steps.push({ label: "Solana reference", status: "verified", detail: `Read both mint accounts together at finalized slot ${reference.slot}.` });
  const lookupUrl = (mint: string) => template.href.replace(":value", mint);
  const checkMint = async (sample: typeof samples[number], index: number, reopen: boolean): Promise<Step> => {
    const label = reopen ? `Reopen ${sample.label} report` : `${sample.label} report`;
    const url = lookupUrl(sample.mint);
    try {
      signal.throwIfAborted();
      return { label, url, ...evaluateMint(await readReport(request, url, signal), sample.mint, reference.facts[index]) };
    } catch { return { label, url, status: "unavailable", detail: "The public report could not be read within the time or size limit." }; }
  };
  const valid = await Promise.all(samples.map((sample, i) => checkMint(sample, i, false)));
  steps.push(...valid);
  let control: Step;
  try {
    signal.throwIfAborted();
    control = { label: "Malformed input", ...evaluateControl(await readReport(request, lookupUrl(invalidMint), signal)) };
  } catch { control = { label: "Malformed input", status: "unavailable", detail: "Could not read the malformed-input response." }; }
  steps.push(control);
  const reopened = await Promise.all(samples.flatMap((sample, i) => valid[i].status === "verified" ? [checkMint(sample, i, true)] : []));
  steps.push(...reopened);
  if (steps.some(step => step.status === "contradicted")) return finish("contradicted", "At least one tested lookup returned a result inconsistent with its input or the finalized mint account.");
  if (reopened.length === samples.length && reopened.every(step => step.status === "verified") && control.status === "verified") {
    return finish("verified", "Two public Solana mint lookups matched independent on-chain data, reopened with the same facts, and rejected malformed input.");
  }
  if (valid.some(step => step.status === "verified" || step.status === "partial")) return finish("partial", "Some mint-report evidence matched. The complete two-mint, reopen and malformed-input check did not pass.");
  if (valid.every(step => step.status === "unavailable")) return finish("unavailable", "Neither public mint report was available for comparison.");
  return finish("unverified", "The public responses did not establish input-specific Solana mint results.");
}
