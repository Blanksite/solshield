import { afterEach, describe, expect, it, vi } from "vitest";
import catalog from "../src/lib/tool-messages.json";
import { knownPlace } from "../src/lib/known-places";
import { findStart, followMoney, leavers, type Holding, type Outflow, type TrailSource, type TrailStart } from "../src/lib/money-trail";
import { scanAfter, solanaFlow, traceMoney } from "../src/lib/money-trail-sources";
import { readNearStatus } from "../src/lib/near-intents-solana";
import { describeFacts } from "../src/lib/terminal-answer";
import { shareContent } from "../src/lib/terminal-share";
import { cleanTrail, gap, stepLine, trailReport, trailVerdict, type TrailEndReason, type TrailEvent, type TrailFacts, type TrailProof, type TrailStep } from "../src/lib/terminal-trail";
import { cleanFacts, type Line } from "../src/lib/wallet-terminal";
import type { IncidentReport, IncidentTransfer } from "../src/lib/wallet-incident";

const wallet = (n: number) => "0x" + n.toString(16).padStart(40, "0"), hash = (n: number) => "0x" + n.toString(16).padStart(64, "0");
const ME = wallet(1), THIEF = wallet(2), POOL = wallet(3), BINANCE = "0x28c6c06298d514db089934071355e5743bf21d60";
const USDC = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913", PEPE = "0x" + "44".repeat(20);

const transfer = (over: Partial<IncidentTransfer>): IncidentTransfer => ({ instruction: "log 1", asset: "token", mint: USDC, amount: "500", unit: "USDC", tokenSymbol: "USDC", tokenLabelSource: "registry", source: ME, destination: THIEF, authorityType: "unknown", ...over });
const report = (over: Partial<IncidentReport>): IncidentReport => ({
  network: "base", networkLabel: "Base", explorerBase: "", nativeSymbol: "ETH", signature: hash(1), wallet: null, walletObserved: false, status: "success", slot: 100, time: 1_000, feePayer: ME, fee: "0", signers: [ME],
  transfers: [], approvals: [], balances: [], notes: [], ...over,
});
const none = async () => false;

describe("where the trail starts", () => {
  it("follows a loss and leaves a trade alone", async () => {
    expect(await findStart(report({ transfers: [transfer({})] }), new Map(), new Map(), none)).toMatchObject({ from: ME, holding: { wallet: THIEF, amount: 500, coin: { id: USDC, symbol: "USDC" } } });
    const trade = report({ transfers: [transfer({ destination: POOL }), transfer({ source: POOL, destination: ME, mint: PEPE, amount: "9", tokenSymbol: "PEPE" })] });
    expect(leavers(trade, new Map()).some(item => item.owner === ME)).toBe(false);
    expect(await findStart(trade, new Map(), new Map(), async (_, address) => address === POOL)).toBeNull();
  });
  it("sees through the contract that passes the money on", async () => {
    const start = await findStart(report({ transfers: [transfer({ destination: POOL }), transfer({ source: POOL, destination: THIEF, amount: "480" })] }), new Map(), new Map(), none);
    expect(start?.holding).toMatchObject({ wallet: THIEF, amount: 480 });
  });
  it("picks the most valuable coin, and the robbed wallet when the thief signed", async () => {
    const both = report({ transfers: [transfer({ mint: PEPE, amount: "1000000", tokenSymbol: "PEPE", tokenLabelSource: "contract" }), transfer({ amount: "20" })] });
    expect((await findStart(both, new Map(), new Map([[PEPE, 0.01], [USDC, 1]]), none))?.holding.coin.symbol).toBe("PEPE");
    expect((await findStart(both, new Map(), new Map(), none))?.holding.coin.symbol).toBe("USDC");
    const drained = report({ feePayer: THIEF, signers: [THIEF], transfers: [transfer({ source: POOL, amount: "9" }), transfer({ amount: "7" })] });
    expect(await findStart(drained, new Map(), new Map(), async (_, address) => address === POOL)).toMatchObject({ from: ME });
  });
});

const start = (over: Partial<Holding> = {}, more: Partial<TrailStart> = {}): TrailStart => ({
  from: ME, place: null, contract: false, others: 0, ...more, holding: { network: "base", wallet: THIEF, coin: { id: USDC, symbol: "USDC" }, amount: 1_000, hash: hash(1), block: 1, time: 1_000, ...over },
});
const out = (over: Partial<Outflow>): Outflow => ({ hash: hash(2), block: 2, time: 1_060, to: wallet(9), amount: 1_000, place: knownPlace(over.to ?? ""), contract: false, ...over });
const source = (flows: Record<string, Outflow[] | "busy">, over: Partial<TrailSource> = {}): TrailSource => ({
  outflows: async ({ wallet: address }) => { const list = flows[address] ?? []; return list === "busy" ? { list: [], busy: true } : { list, busy: false }; },
  received: async () => null, crossed: async () => null, balance: async () => 1_000, isContract: none, ...over,
});
async function walk(begin: TrailStart, from: TrailSource) {
  const events: TrailEvent[] = [];
  for await (const event of followMoney(begin, from, Date.now() + 5_000)) events.push(event);
  const steps = events.flatMap(event => event.type === "step" ? [event.step] : []), proofs = events.flatMap(event => event.type === "step" ? [event.proof] : []), last = events.at(-1);
  if (last?.type !== "end") throw new Error("The trail has no end");
  return { steps, proofs, end: last.end, facts: { kind: "trail", steps, end: last.end } as TrailFacts };
}

describe("following the money", () => {
  it("stops at an exchange and names it", async () => {
    const { steps, end, proofs } = await walk(start(), source({ [THIEF]: [out({ to: wallet(9) })], [wallet(9)]: [out({ hash: hash(3), time: 2_000, to: BINANCE })] }));
    expect(steps.map(step => step.kind)).toEqual(["start", "move", "move"]);
    expect(end).toMatchObject({ reason: "exchange", name: "Binance" });
    expect(proofs.at(-1)).toMatchObject({ to: BINANCE, hash: hash(3), url: "https://basescan.org/tx/" + hash(3) });
  });
  it("follows the largest part and says that there were others", async () => {
    const { steps } = await walk(start(), source({ [THIEF]: [out({ to: wallet(5), amount: 200 }), out({ hash: hash(4), to: wallet(6), amount: 750 }), out({ hash: hash(5), to: wallet(7), amount: 2 })] }));
    expect(steps[1]).toMatchObject({ amount: "750", others: 1, mixed: false });
  });
  it("says so when other money was mixed in, or when most of it never left", async () => {
    expect((await walk(start(), source({ [THIEF]: [out({ amount: 5_000 })] }))).steps[1].mixed).toBe(true);
    expect((await walk(start(), source({ [THIEF]: [out({ amount: 50 })] }))).end).toEqual({ reason: "still", name: null, balance: { amount: "1,000", token: "USDC" } });
  });
  it("keeps going after a trade and a bridge", async () => {
    const DAI = { id: PEPE, symbol: "DAI" };
    const { steps, end, proofs } = await walk(start(), {
      ...source({}),
      outflows: async ({ network, coin }) => ({ busy: false, list: network === "ethereum" ? [] : coin.symbol === "USDC" ? [out({ to: POOL, contract: true })] : [out({ hash: hash(7), to: POOL, contract: true, amount: 990 })] }),
      received: async ({ coin }) => coin.symbol === "USDC" ? { coin: DAI, amount: 990 } : null,
      crossed: async ({ coin }) => coin.symbol === "DAI" ? { via: "Circle CCTP", network: "ethereum", wallet: THIEF, coin: DAI, amount: 989, hash: hash(8), block: 5, time: 1_200 } : null,
      balance: async () => 989,
    });
    expect(steps.map(step => [step.kind, step.got?.token ?? null, step.toNetwork])).toEqual([["start", null, null], ["swap", "DAI", null], ["bridge", null, "Ethereum"]]);
    expect(proofs.at(-1)).toMatchObject({ hash: hash(7), arrived: { hash: hash(8), url: "https://etherscan.io/tx/" + hash(8) } });
    expect(end).toMatchObject({ reason: "still", balance: { amount: "989", token: "DAI" } });
  });
  it("says it when the coin changes on the way over", async () => {
    const { steps } = await walk(start(), source({ [THIEF]: [out({ to: POOL })] }, { crossed: async ({ network }) => network === "base" ? { via: "NEAR Intents", network: "ethereum", wallet: wallet(9), coin: { id: PEPE, symbol: "USDT" }, amount: 998, hash: hash(8), block: 5, time: 1_200 } : null }));
    expect(stepLine(steps[1])).toEqual(["Moved {0} to {1} as {2}", "1,000 USDC", "Ethereum", "998 USDT"]);
  });
  it("still follows money that was split over many wallets", async () => {
    const { steps } = await walk(start(), source({ [THIEF]: Array.from({ length: 20 }, (_, i) => out({ hash: hash(20 + i), to: wallet(20 + i), amount: 50 })) }));
    expect(steps[1]).toMatchObject({ kind: "move", others: 7 });
  });
  it("admits when it can't go on", async () => {
    expect((await walk(start(), source({ [THIEF]: "busy" }))).end.reason).toBe("busy");
    expect((await walk(start(), source({ [THIEF]: Array.from({ length: 45 }, (_, i) => out({ hash: hash(50 + i), amount: 100, to: wallet(60 + i) })) }))).end.reason).toBe("busy");
    expect((await walk(start(), source({}, { balance: async () => 3 }))).end.reason).toBe("lost");
    expect((await walk(start(), source({ [THIEF]: [out({ amount: 80_000 })] }))).end.reason).toBe("busy");
    // A small part left, and the rest is gone without a payment we can read.
    expect((await walk(start(), source({ [THIEF]: [out({ amount: 150 })] }, { balance: async () => 3 }))).end.reason).toBe("lost");
    expect((await walk(start(), source({}, { outflows: async () => { throw new Error("offline"); } }))).end.reason).toBe("lost");
    expect((await walk(start({}, { contract: true }), source({}))).end.reason).toBe("app");
    // Two wallets that keep sending it back and forth can't keep us busy forever.
    const circle = await walk(start(), source({ [THIEF]: [out({ to: wallet(9) })], [wallet(9)]: [out({ to: THIEF })] }));
    expect(circle.end.reason).toBe("limit");
    expect(circle.steps.length).toBeLessThanOrEqual(12);
  });
});

describe("reading an index that runs backwards", () => {
  const row = (time: number, amount: number) => ({ hash: hash(time), time, amount });
  /** Pages of three rows, newest first. */
  const index = (rows: ReturnType<typeof row>[], calls: (number | null)[] = []) => async (until: number | null) => {
    calls.push(until);
    const page = rows.filter(item => until === null || item.time < until).sort((a, b) => b.time - a.time).slice(0, 3);
    return { items: page, more: page.length === 3, oldest: page.at(-1)?.time ?? null };
  };
  const after = { hash: hash(1_000), time: 1_000, amount: 100 };
  it("finds the first payment after the money arrived, and not what happened before", async () => {
    const day = 86_400, rows = [row(500, 100), row(1_000, 100), row(2_000, 90), ...Array.from({ length: 9 }, (_, i) => row(20 * day + i * day, 100))];
    const { list, busy } = await scanAfter(index(rows), after);
    expect([busy, list[0].time, list.some(item => item.time < 1_000 || item.hash === after.hash)]).toEqual([false, 2_000, false]);
  });
  it("gives up on a wallet with too much traffic", async () => {
    const { busy } = await scanAfter(index(Array.from({ length: 60 }, (_, i) => row(1_001 + i * 60, 1))), after);
    expect(busy).toBe(true);
  });
});

describe("Solana", () => {
  const V = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM", W = "BmFdpraQhkiDQE6SnfG5omcA1VwzqfXrwtNYBwWTymy6", OWNER = "FWznbcNXWQuHTawe9RxvQ2LdCENssh12dsznf4RiouN5", MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", MEME = "61V8vBaqAGMpgDQi4JcAwo1dmBGHsyhzodcPqnEVpump";
  const on = (over: Partial<IncidentReport>) => report({ network: "solana", nativeSymbol: "SOL", signature: "s", feePayer: OWNER, signers: [OWNER], ...over });
  it("tells a payment from a trade", () => {
    const paid = on({ transfers: [transfer({ mint: MINT, source: "a", sourceOwner: OWNER, destination: "b", destinationOwner: W, amount: "70" })] });
    expect(solanaFlow(paid, [], { wallet: OWNER, coin: { id: MINT, symbol: "USDC", account: "a" } })).toMatchObject({ back: null, out: { to: W, amount: 70, account: "b", place: { kind: "exchange", name: "KuCoin" } } });
    const sold = on({ ...paid, balances: [{ account: "c", owner: OWNER, mint: MEME, delta: "9000" }] });
    expect(solanaFlow(sold, [], { wallet: OWNER, coin: { id: MINT, symbol: "USDC", account: "a" } }).back).toMatchObject({ mint: MEME, amount: 9000, account: "c" });
  });
  it("ignores dust and money moved to an own account", () => {
    const own = on({ transfers: [transfer({ asset: "sol", mint: null, source: OWNER, destination: "own", amount: "2" }), transfer({ asset: "sol", mint: null, source: OWNER, destination: V, amount: "0.00001" })], balances: [{ account: "own", owner: OWNER, mint: "So11111111111111111111111111111111111111112", delta: "2" }] });
    expect(solanaFlow(own, [], { wallet: OWNER, coin: { id: null, symbol: "SOL" } }).out).toBeNull();
  });
  it("names the bridge when money leaves through one", () => {
    const gone = on({ transfers: [transfer({ mint: MINT, source: "a", sourceOwner: OWNER, destination: "vault", amount: "70" })] });
    expect(solanaFlow(gone, ["src5qyZHqTqecJV4aY6Cb6zDZLMDzrDKKezs22MPHr4"], { wallet: OWNER, coin: { id: MINT, symbol: "USDC" } }).out?.place).toEqual({ kind: "bridge", name: "deBridge" });
  });
});

const step = (over: Partial<TrailStep> = {}): TrailStep => ({ kind: "move", network: "Base", time: 1_795_861_105_000, amount: "9,805", token: "USDC", got: null, place: null, toNetwork: null, others: 0, mixed: false, ...over });
const REASONS: TrailEndReason[] = ["exchange", "mixer", "bridge", "app", "still", "busy", "lost", "limit"];

describe("what people get to see", () => {
  const steps = [step({ kind: "start" }), step({ kind: "swap", got: { amount: "9,800", token: "DAI" }, time: 1_795_861_165_000 }), step({ kind: "bridge", toNetwork: "Ethereum", mixed: true }), step({ place: { kind: "reported", name: "Reported wallet" }, others: 2 }), step({ place: { kind: "exchange", name: "Binance" } })];
  const facts: TrailFacts = { kind: "trail", steps, end: { reason: "exchange", name: "Binance", balance: null } };
  const proofs: TrailProof[] = steps.map((_, i) => ({ from: ME, to: THIEF, hash: hash(i + 1), url: "https://basescan.org/tx/" + hash(i + 1) }));

  it("never says who did it", () => {
    for (const reason of REASONS) expect(trailVerdict({ ...facts, end: { reason, name: "Binance", balance: null } }).points).toContainEqual(["This shows where the money went, not who took it."]);
  });
  it("keeps addresses away from the AI and the shared picture", () => {
    const sent = cleanFacts({ ...facts, proofs, end: { ...facts.end, name: `Binance ${THIEF}` }, steps: [{ ...steps[0], token: "see evil.com", from: ME }, ...steps.slice(1)] });
    expect(describeFacts(sent)).not.toMatch(/0x[0-9a-f]{8}|evil/i);
    expect(JSON.stringify(shareContent(facts))).not.toMatch(/0x[0-9a-f]{8}/i);
    expect(cleanTrail({ steps: [], end: facts.end })).toBeNull();
    expect(cleanTrail({ steps, end: { reason: "guilty" } })).toBeNull();
  });
  it("writes a report with every transaction in it", () => {
    const text = trailReport(facts, proofs, new Date("2026-12-29T10:00:00Z"));
    for (const proof of proofs) expect(text).toContain(proof.hash);
    expect(text).toContain("Result: The money went to Binance.");
    expect(text).toContain("2. Changed 9,805 USDC into 9,800 DAI on Base\n   Time: 2026-11-28 10:19 UTC");
    expect(text).not.toMatch(/\{\d\}|undefined|null/);
  });
  it("has every line in every language", () => {
    const ends = REASONS.flatMap(reason => [null, "Relay"].flatMap(name => [null, { amount: "1", token: "USDC" }].flatMap(balance => { const { title, points } = trailVerdict({ ...facts, steps: name ? steps : steps.slice(0, 1), end: { reason, name, balance } }); return [title, ...points]; })));
    const lines: Line[] = [...ends, ...[...steps, step(), step({ kind: "swap" }), step({ kind: "bridge" }), step({ kind: "bridge", toNetwork: "Ethereum", got: { amount: "1", token: "USDT" } })].map(stepLine), ...[10, 60, 600, 9_000, 900_000].map(time => gap(0, time * 1_000)!)];
    for (const [text] of lines) expect(Object.keys(catalog), text).toContain(text);
  });
});

describe("the whole way", () => {
  it("has a list of places that doesn't contradict itself", () => {
    expect(knownPlace(BINANCE.toUpperCase().replace("0X", "0x"))).toEqual({ kind: "exchange", name: "Binance" });
    expect(knownPlace("H8sMJSCQxfKiFTCfDR3DUMLPwcRbM61LGFJ8N4dK3WjS")).toEqual({ kind: "exchange", name: "Coinbase" });
    expect(knownPlace("0x910cbd523d972eb0a6f4cae4618ad62622b39dbf")).toMatchObject({ kind: "mixer" });
    expect(knownPlace(ME)).toBeNull();
  });
  it("says when a transaction can't be found", async () => {
    const events: TrailEvent[] = [], real = globalThis.fetch;
    globalThis.fetch = async () => Response.json({ jsonrpc: "2.0", id: 1, result: null });
    try { for await (const event of traceMoney(hash(9), Date.now() + 1_000, source({}))) events.push(event); } finally { globalThis.fetch = real; }
    expect(events).toEqual([{ type: "none", reason: "missing" }]);
  });
});

describe("POST /api/terminal/trail", () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
  const call = async (id: unknown, key = "test-trail-secret") => {
    vi.stubEnv("SOLSHIELD_API_SECRET", "test-trail-secret");
    const mock = vi.fn(async () => Response.json({ jsonrpc: "2.0", id: 1, result: null })); vi.stubGlobal("fetch", mock);
    const { POST } = await import("../src/app/api/terminal/trail/route");
    const response = await POST(new Request("http://localhost:3000/api/terminal/trail", { method: "POST", headers: { "Content-Type": "application/json", "x-solshield-api-key": key }, body: JSON.stringify({ id }) }));
    return { response, mock };
  };
  it("sends one line per event, and caches nothing", async () => {
    const { response } = await call(hash(9));
    expect(response.headers.get("Content-Type")).toContain("x-ndjson");
    expect(response.headers.get("Cache-Control")).toContain("no-store");
    expect((await response.text()).trim().split("\n").map(line => JSON.parse(line))).toEqual([{ type: "none", reason: "missing" }]);
  });
  it("asks nobody about anything but a transaction", async () => {
    for (const id of [ME, "hello", 12, null]) {
      const { response, mock } = await call(id);
      expect(response.status).toBe(400);
      expect(mock).not.toHaveBeenCalled();
    }
    expect((await call(hash(9), "wrong")).response.status).toBe(401);
  });
  it("stops at the daily maximum", async () => {
    vi.stubEnv("TERMINAL_DAILY_TRAILS", "0");
    const { response, mock } = await call(hash(9));
    expect([response.status, (await response.json()).limit]).toEqual([429, "everyone"]);
    expect(mock).not.toHaveBeenCalled();
  });
});

describe("NEAR Intents from Solana", () => {
  // Public answer of NEAR Intents for a real transfer, with a made-up recipient.
  const answer = (over: object = {}, request: object = {}) => ({
    status: "SUCCESS", swapDetails: { amountInFormatted: "2986.169661", amountOutFormatted: "2984.684334", originChainTxHashes: [{ hash: "5zYx" }], destinationChainTxHashes: [{ hash: hash(9) }], ...over },
    quoteResponse: { quote: { depositAddress: "6wao" }, quoteRequest: { depositType: "ORIGIN_CHAIN", recipientType: "DESTINATION_CHAIN", originAsset: "nep141:sol-5ce3bf3a31af18be40ba30f721101b4341690186.omft.near", destinationAsset: "nep141:eth-0x6b175474e89094c44da98b954eedeac495271d0f.omft.near", recipient: THIEF, ...request } },
  });
  const sent = { to: "6wao", hash: "5zYx", amount: 2986.169661 };
  it("finds where it came out", () => {
    expect(readNearStatus(answer(), sent)).toEqual({ network: "ethereum", name: "Ethereum", hash: hash(9), recipient: THIEF, amount: 2984.684334, symbol: null });
    expect(readNearStatus(answer({}, { destinationAsset: "nep141:btc.omft.near", recipient: "bc1qexampleexampleexample" }), sent)).toMatchObject({ network: null, name: "Bitcoin", symbol: "BTC" });
    expect(readNearStatus(answer({}, { destinationAsset: "nep245:v2_1.omni.hot.tg:56_11111111111111111111" }), sent)).toMatchObject({ network: "bsc", symbol: "BNB" });
  });
  it("ignores another payment, another address and an unfinished one", () => {
    for (const [raw, over] of [[answer(), { hash: "other" }], [answer(), { to: "other" }], [answer(), { amount: 12 }], [{ ...answer(), status: "PROCESSING" }, {}], [null, {}], [answer({}, { recipient: "<b>" }), {}], [answer({}, { destinationAsset: "nep141:new.omft.near" }), {}]] as const) expect(readNearStatus(raw, { ...sent, ...over })).toBeNull();
  });
  it("ends at a network we can't read, and says which", async () => {
    const { steps, end, facts } = await walk(start({ network: "solana" }), { ...source({ [THIEF]: [out({})] }), crossed: async from => from.wallet === THIEF ? { via: "NEAR Intents", beyond: "Bitcoin", to: "bc1q", got: { amount: 0.03, symbol: "BTC" } } : null });
    expect(steps.at(-1)).toMatchObject({ kind: "bridge", toNetwork: "Bitcoin", got: { amount: "0.03", token: "BTC" } });
    expect(end).toMatchObject({ reason: "bridge", name: "NEAR Intents" });
    expect(trailVerdict(facts).points[0]).toEqual(["It came out on {0}. We can’t follow it there yet.", "Bitcoin"]);
    expect(Object.keys(catalog)).toContain("It came out on {0}. We can’t follow it there yet.");
  });
});
