import { readPublicBody } from "./url-safety";
import type { BuildCheckReport, ClaimVsProofRow, EscrowReceipt, ParsedTargetInput, RobinhoodEscrowUsage } from "./types";

const CONFIG = "https://pyraagent.com/api/config";
const EXPLORER = "https://robinhoodchain.blockscout.com";
// This configured Robinhood archive reader supports eth_call at an explicit finalized block.
const RPC = "https://robinhood.rpc.pinax.network";
const PYRA = "0xcbacbb43819a29f4d864a6b9de51e9be1f244210";
const USDG = "0x5fc5360d0400a0fd4f2af552add042d716f1d168";
const ESCROW = "0x0757c1c8180dfac066d6596421150a53d84545bd";
const HASH = /^0x[0-9a-f]{64}$/i;
const LIMIT = 50;
const BLOCK_WINDOW = 1_048_576;
// keccak256 of JobCreated(bytes32,address,uint256,uint64,uint32,bytes32),
// JobAssigned(bytes32,address), JobReleased(bytes32,address,uint256), JobRefunded(bytes32,address,uint256).
const topic = {
  funding: "0x6782796622cc94fe81fdeb5f13a571f0536c6a673c8e1b61f692aacf0e0f2d0e",
  assignment: "0x6d9400c77bd5f18f64fd64198f82de05854b956caf8412288278cf378bf3a420",
  release: "0x69dc5b5b0868890e5d51ac77964293ac42461990f49816061b0e058819f37e9e",
  refund: "0xa29cbf249cfa7f4623dd9da8fb1b5a81ce77895327f92a86a8539d4b823333a6",
  transfer: "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef",
} as const;
type Action = Exclude<keyof typeof topic, "transfer">;
type Job = RobinhoodEscrowUsage["jobs"][number];
type RpcLog = { address?: string; topics?: string[]; data?: string; removed?: boolean; logIndex?: string };
type IndexLog = RpcLog & { transactionHash?: string; blockNumber?: string };
type Receipt = { transactionHash?: string; status?: string; blockNumber?: string; blockHash?: string; logs?: RpcLog[] };
type Block = { number?: string; hash?: string; timestamp?: string };
type Candidate = { action: Action; job: string; hash: string; block: number; index: number };
type EventReceipt = EscrowReceipt & { order: number };
type Query = { method: string; params: unknown[] };
type BatchItem = { id: number; result?: unknown; error?: unknown };

function eligible(target: ParsedTargetInput) {
  if (target.kind === "website") return ["pyraagent.com", "www.pyraagent.com"].includes(target.hostname ?? "");
  if (target.kind !== "evm_contract" || target.mintAddress?.toLowerCase() !== PYRA) return false;
  const url = target.normalizedUrl && URL.canParse(target.normalizedUrl) ? new URL(target.normalizedUrl) : null;
  // A bare contract uses the parser's unqualified Dex search. Explicit foreign chains must stay foreign.
  return !url || url.hostname === "robinhoodchain.blockscout.com" ||
    (url.hostname === "dexscreener.com" && (url.pathname === "/search" || url.pathname.startsWith("/robinhood/")));
}

function hexNumber(raw: unknown) {
  if (typeof raw !== "string" || !/^0x[0-9a-f]{1,14}$/i.test(raw)) return null;
  const n = Number(BigInt(raw));
  return Number.isSafeInteger(n) ? n : null;
}

function candidates(items: IndexLog[], escrow: string, fromBlock: number, finalized: number) {
  const list: Candidate[] = [];
  for (const item of items) {
    const [signature, job] = item?.topics ?? [];
    const hash = item?.transactionHash;
    const block = hexNumber(item?.blockNumber);
    const index = hexNumber(item?.logIndex);
    if (item?.removed || item?.address?.toLowerCase() !== escrow || !job || !HASH.test(job) || !hash || !HASH.test(hash) ||
        block === null || index === null || block < fromBlock || block > finalized) continue;
    const action = (["funding", "assignment", "release", "refund"] as const).find(k => topic[k] === signature?.toLowerCase());
    if (action) list.push({ action, job: job.toLowerCase(), hash: hash.toLowerCase(), block, index });
  }
  return list.sort((a, b) => b.block - a.block || b.index - a.index);
}

function topicAddress(word?: string) {
  return word && /^0x0{24}[0-9a-f]{40}$/i.test(word) ? "0x" + word.slice(-40).toLowerCase() : null;
}

function verifyEvent(candidate: Candidate, receipt: Receipt | undefined, header: Block | undefined, escrow: string): EventReceipt | undefined {
  const unix = hexNumber(header?.timestamp);
  if (!unix || unix > 253402300799 || !header?.hash || !HASH.test(header.hash) || receipt?.status !== "0x1" ||
      receipt.transactionHash?.toLowerCase() !== candidate.hash || receipt.blockHash?.toLowerCase() !== header.hash.toLowerCase() ||
      hexNumber(header.number) !== candidate.block || hexNumber(receipt.blockNumber) !== candidate.block || !Array.isArray(receipt.logs)) return;
  const live = receipt.logs.filter(log => log && !log.removed);
  const { action } = candidate;
  // A single transfer can otherwise be misattributed when the same receipt contains batched job payments.
  const directionalTopics: string[] = action === "release" || action === "refund" ? [topic.release, topic.refund] : [topic[action]];
  const events = live.filter(log => log.address?.toLowerCase() === escrow && directionalTopics.includes(log.topics?.[0]?.toLowerCase() ?? ""));
  if (events.length !== 1) return;
  const [event] = events;
  const words = event.topics ?? [];
  const account = topicAddress(words[2]);
  const order = hexNumber(event.logIndex);
  if (!account || account === escrow || /^0x0{40}$/.test(account) || order !== candidate.index || words.length !== 3 ||
      words[0].toLowerCase() !== topic[action] || words[1]?.toLowerCase() !== candidate.job) return;
  const base = { hash: candidate.hash, block: candidate.block, observedAt: new Date(unix * 1000).toISOString(), account, order };
  if (action === "assignment") return event.data === "0x" ? { ...base, amountRaw: "0" } : undefined;
  if (!event.data || !(action === "funding" ? /^0x[0-9a-f]{256}$/i : HASH).test(event.data)) return;
  const amount = BigInt(event.data.slice(0, 66));
  if (amount <= 0n) return;
  const from = action === "funding" ? account : escrow;
  const to = action === "funding" ? escrow : account;
  // All USDG movements touching these endpoints must be explained by the one transfer.
  // A same-transaction reversal or a pass-through cannot prove a net payout or deposit.
  const transfers = live.filter(log => log.address?.toLowerCase() === USDG && log.topics?.[0]?.toLowerCase() === topic.transfer &&
    log.topics.slice(1).some(word => [from, to].includes(topicAddress(word) ?? "")));
  const [move] = transfers;
  if (transfers.length !== 1 || move.topics?.length !== 3 || topicAddress(move.topics[1]) !== from ||
      topicAddress(move.topics[2]) !== to || !move.data || !HASH.test(move.data) || BigInt(move.data) !== amount) return;
  return { ...base, amountRaw: amount.toString() };
}

function precedes(a: EventReceipt, b: EventReceipt) {
  return a.block < b.block || (a.block === b.block && a.order < b.order);
}

export async function collectRobinhoodEscrow(target: ParsedTargetInput, fetchImpl = fetch): Promise<RobinhoodEscrowUsage | undefined> {
  if (!eligible(target)) return;
  const scan: RobinhoodEscrowUsage = { chainId: 4663, asset: USDG, projectConfig: CONFIG,
    checkedAt: new Date().toISOString(), status: "unavailable", logsSampled: 0, jobs: [] };
  const signal = AbortSignal.timeout(9000);
  async function json<T>(url: string, init?: RequestInit): Promise<T> {
    const res = await fetchImpl(url, { ...init, signal, redirect: "error" });
    if (!res.ok) throw new Error("Evidence source unavailable");
    return JSON.parse((await readPublicBody(res, 1024 * 1024)).toString("utf8")) as T;
  }
  async function batch(queries: Query[]) {
    const results = await json<BatchItem[]>(RPC, { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(queries.map((q, id) => ({ jsonrpc: "2.0", id, ...q }))) });
    if (!Array.isArray(results) || results.length !== queries.length || new Set(results.map(item => item.id)).size !== results.length) {
      throw new Error("Incomplete RPC batch");
    }
    return queries.map((_, id) => {
      const result = results.find(item => item.id === id);
      if (!result || result.error || !("result" in result)) throw new Error("RPC call unavailable");
      return result.result;
    });
  }
  try {
    const [config, [network, head]] = await Promise.all([
      json<{ network?: string; chainId?: number; token?: { address?: string }; usdg?: string; contracts?: { escrow?: string } }>(CONFIG),
      batch([{ method: "eth_chainId", params: [] }, { method: "eth_getBlockByNumber", params: ["finalized", false] }]),
    ]);
    const escrow = config.contracts?.escrow?.toLowerCase();
    const finalized = hexNumber((head as Block | null)?.number);
    if (!finalized || network !== "0x1237" || config.network !== "mainnet" || config.chainId !== scan.chainId ||
        config.token?.address?.toLowerCase() !== PYRA || config.usdg?.toLowerCase() !== USDG ||
        escrow !== ESCROW) return scan;
    scan.escrow = escrow;
    scan.finalizedBlock = finalized;
    const fromBlock = Math.max(0, finalized - BLOCK_WINDOW + 1);
    scan.fromBlock = fromBlock;
    const at = "0x" + finalized.toString(16);
    const eventSignatures = [topic.funding, topic.assignment, topic.release, topic.refund];
    const [decimals, ...pages] = await batch([
      { method: "eth_call", params: [{ to: USDG, data: "0x313ce567" }, at] },
      ...eventSignatures.map(signature => ({ method: "eth_getLogs", params: [{ address: escrow,
        fromBlock: "0x" + fromBlock.toString(16), toBlock: at, topics: [signature] }] })),
    ]);
    if (!pages.every(Array.isArray) || typeof decimals !== "string" || !HASH.test(decimals) || BigInt(decimals) !== 6n) return scan;
    const listed = candidates(pages.flat() as IndexLog[], escrow, fromBlock, finalized).slice(0, LIMIT);
    scan.logsSampled = listed.length;
    const outcomes = listed.filter(row => row.action === "release" || row.action === "refund");
    const jobs = [...new Set(outcomes.map(row => row.job))].slice(0, 2);
    const selected = listed.filter(row => jobs.includes(row.job));
    // Only unique witnesses are eligible, at most funding, assignment and settlement per job.
    const witnesses = selected.filter(row => {
      const settlement = row.action === "refund" || row.action === "release";
      return selected.filter(other => other.job === row.job && (settlement
        ? other.action === "refund" || other.action === "release" : other.action === row.action)).length === 1;
    });
    const hashes = [...new Set(witnesses.map(row => row.hash))];
    const blocks = [...new Set(witnesses.map(row => row.block))];
    if (!hashes.length) return { ...scan, status: "unverified" };
    const requests: Query[] = [
      ...hashes.map(hash => ({ method: "eth_getTransactionReceipt", params: [hash] })),
      ...blocks.map(n => ({ method: "eth_getBlockByNumber", params: ["0x" + n.toString(16), false] })),
    ];
    const results = await batch(requests);
    function witness(group: Candidate[]) {
      if (group.length !== 1) return;
      const [row] = group;
      return verifyEvent(row, results[hashes.indexOf(row.hash)] as Receipt, results[hashes.length + blocks.indexOf(row.block)] as Block, escrow!);
    }
    for (const jobId of jobs) {
      const events = selected.filter(row => row.job === jobId);
      const ends = events.filter(row => row.action === "release" || row.action === "refund");
      const settlement = witness(ends);
      if (!settlement) continue;
      const action = ends[0].action as Job["action"];
      const funding = witness(events.filter(row => row.action === "funding"));
      const assignment = action === "release" ? witness(events.filter(row => row.action === "assignment")) : undefined;
      const sameFunding = !!funding && funding.amountRaw === settlement.amountRaw && precedes(funding, settlement);
      const matchesRole = action === "refund" ? funding?.account === settlement.account :
        !!assignment && !!funding && assignment.account === settlement.account && precedes(funding, assignment) && precedes(assignment, settlement);
      scan.jobs.push({ jobId, action, settlement, funding, assignmentHash: assignment?.hash, matched: sameFunding && matchesRole });
    }
    return { ...scan, status: scan.jobs.length ? "observed" : "unverified" };
  } catch { return scan; }
}

function amount(raw: string) {
  const digits = raw.padStart(7, "0");
  return digits.slice(0, -6) + "." + digits.slice(-6).replace(/0+$/, "").padEnd(2, "0") + " USDG";
}

export function attachEscrowClaims(report: BuildCheckReport, scan?: RobinhoodEscrowUsage) {
  if (!scan) return;
  report.escrowUsage = scan;
  const rows: ClaimVsProofRow[] = [];
  const chain = "Robinhood mainnet";
  for (const job of scan.jobs) {
    const { settlement, funding } = job;
    const short = job.jobId.slice(0, 10);
    const id = "escrow:4663:" + scan.escrow + ":" + job.jobId;
    const destination = job.action === "refund" ? "the original funder" : "the assigned worker";
    rows.push({ id: id + ":" + job.action, claim: `Job ${short} · ${job.action === "refund" ? "escrow refund" : "worker payout"}`,
      status: job.matched ? "VERIFIED" : "MIXED",
      evidence: `${amount(settlement.amountRaw)} left escrow for ${settlement.account} at block ${settlement.block} on ${settlement.observedAt.slice(0,10)} UTC. ` +
        (job.matched ? `The amount matches this job's funding and the recipient matches ${destination}.` : "The sampled receipts do not establish the full funding and recipient history."),
      source: { label: "Settlement transaction", chain, url: EXPLORER + "/tx/" + settlement.hash } });
    if (funding) rows.push({ id: id + ":funding", claim: `Job ${short} · escrow funding`, status: "VERIFIED",
      evidence: `${funding.account} transferred ${amount(funding.amountRaw)} into the project's escrow at block ${funding.block} on ${funding.observedAt.slice(0,10)} UTC.`,
      source: { label: "Funding transaction", chain, url: EXPLORER + "/tx/" + funding.hash } });
  }
  if (!rows.length) rows.push({ id: "escrow:4663:pyra:coverage", claim: "Escrow job settlement", status: "UNVERIFIED",
    evidence: scan.status === "unavailable" ? "The project configuration or finalized RPC receipts could not be verified on this scan." :
      `No matched USDG settlement was verified in ${scan.logsSampled} sampled job events from blocks ${scan.fromBlock} to ${scan.finalizedBlock}. Earlier activity remains outside this sample.`,
    source: { label: "Project deployment configuration", chain, url: CONFIG } });
  // This is the evidence for particular jobs, not a count of customers or all-time revenue.
  report.claimsVsProof = [...rows, ...report.claimsVsProof.filter(row => !row.id?.startsWith("escrow:4663:"))];
}
