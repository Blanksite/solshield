import { describe, expect, it, vi, afterEach } from "vitest";
import catalog from "../src/lib/tool-messages.json";
import { emptiedBy } from "../src/lib/money-trail";
import { aroundTheft, evmWay, nearest, indexRows, looksLike, solanaWay, type HistoryRow } from "../src/lib/drain-evidence";
import { describeFacts } from "../src/lib/terminal-answer";
import { causeOf, causeSteps, causeVerdict, cleanCause, HAPPENED, nextQuestion, NO_ANSWERS, QUESTIONS, SELF, swept, WALLETS, WAYS, type CauseFacts } from "../src/lib/terminal-cause";
import { shareContent } from "../src/lib/terminal-share";
import { cleanFacts } from "../src/lib/wallet-terminal";
import type { IncidentReport, IncidentTransfer } from "../src/lib/wallet-incident";

const facts = (over: Partial<CauseFacts> = {}): CauseFacts => ({ kind: "cause", network: "Base", way: "sent", lookalike: false, coins: 1, times: 1, networks: 1, minutes: 0, permissionDays: null, history: true, others: null, ...NO_ANSWERS, ...over });
const sweep = { coins: 6, times: 7, networks: 3, minutes: 4 };
const said = (item: CauseFacts) => [causeVerdict(item).title[0], ...causeVerdict(item).points.map(([text]) => text)].join(" ");

describe("asking only what the blockchain can't show", () => {
  it("asks nothing when the transaction itself has the answer", () => {
    for (const over of [{ way: "permission" }, { way: "message" }, { lookalike: true }] as Partial<CauseFacts>[]) expect(nextQuestion(facts(over))).toBeNull();
  });
  it("skips the first question when the whole wallet was swept", () => {
    expect(nextQuestion(facts(sweep))).toBe("wallets");
    expect(nextQuestion(facts({ ...sweep, wallets: "one" }))).toBe("happened");
    expect(nextQuestion(facts({ ...sweep, wallets: "one", happened: ["none"] }))).toBeNull();
    expect(nextQuestion(facts({ way: "attached" }))).toBe("wallets");
  });
  it("stops when the owner confirmed it", () => {
    expect(nextQuestion(facts())).toBe("self");
    expect(nextQuestion(facts({ self: "yes" }))).toBeNull();
    expect(nextQuestion(facts({ self: "no" }))).toBe("wallets");
  });
  it("doesn't take many coins in one transaction for a stolen key", () => {
    expect(swept(facts({ coins: 8, times: 1 }))).toBe(false);
    expect(swept(facts({ coins: 2, times: 4 }))).toBe(true);
    expect(swept(facts({ way: "permission", ...sweep }))).toBe(false);
  });
});

describe("the most likely cause", () => {
  const cause = (over: Partial<CauseFacts>) => causeOf(facts(over));
  it("points at the device or at the phrase", () => {
    expect(cause({ self: "no", wallets: "one", happened: ["installed"] })).toEqual({ cause: "device", also: null });
    expect(cause({ ...sweep, wallets: "different", happened: ["none"] })).toEqual({ cause: "device", also: null });
    expect(cause({ self: "no", wallets: "same", happened: ["typed"] })).toEqual({ cause: "phrase", also: null });
    expect(cause({ self: "no", wallets: "one", happened: ["stored"] }).cause).toBe("phrase");
    expect(cause({ self: "no", wallets: "one", happened: ["command", "typed"] })).toEqual({ cause: "device", also: "phrase" });
    expect(cause({ self: "no", wallets: "one", happened: ["installed", "typed"] })).toEqual({ cause: "phrase", also: "device" });
  });
  it("doesn't pretend to know", () => {
    expect(cause({ ...sweep, wallets: "one", happened: ["none"] }).cause).toBe("key");
    expect(cause({ way: "unread", self: "unsure", wallets: "unsure", happened: ["none"] }).cause).toBe("unclear");
  });
  it("tells a trick from a break-in", () => {
    expect(cause({ self: "yes" }).cause).toBe("tricked");
    expect(cause({ way: "signed", self: "yes" }).cause).toBe("site");
    expect(cause({ lookalike: true }).cause).toBe("lookalike");
    expect(cause({ way: "permission", permissionDays: 90 }).cause).toBe("permission");
    // Someone with the key doesn't need a lookalike.
    expect(cause({ ...sweep, lookalike: true, wallets: "one", happened: ["none"] }).cause).toBe("key");
  });
});

describe("what people get to read", () => {
  const all = WAYS.flatMap(way => [false, true].flatMap(lookalike => [{}, sweep, { ...sweep, others: 11 }, { others: 1 }, { times: 5, minutes: 300 }, { times: 5, minutes: 1 }].flatMap(size => [null, ...SELF].flatMap(self => [null, ...WALLETS].flatMap(wallets =>
    [null, ...HAPPENED.map(item => [item]), ["command", "typed"] as const, ["installed", "typed"] as const, ["stored", "installed"] as const].map(happened => facts({ way, lookalike, ...size, self, wallets, happened: happened && [...happened], history: way !== "unread" && self !== "no", permissionDays: way === "permission" ? (wallets === "same" ? 1 : wallets === "one" ? 0 : 40) : null })))))));
  it("has every line in every language", () => {
    const lines = new Set([...all.flatMap(item => [causeVerdict(item).title, ...causeVerdict(item).points, ...causeSteps(item)]).map(([text]) => text), ...Object.values(QUESTIONS).flatMap(item => [item.text, ...item.options.map(option => option.label)]).map(([text]) => text)]);
    expect(lines.size).toBeGreaterThan(60);
    for (const text of lines) expect(Object.keys(catalog), text).toContain(text);
  });
  it("says that it's no proof when it goes by what people remember, and keeps it short", () => {
    for (const item of all) {
      if (!["permission", "message", "lookalike"].includes(causeOf(item).cause)) expect(said(item)).toContain("not proof");
      expect(causeVerdict(item).points.length, said(item)).toBeLessThanOrEqual(9);
      expect(causeSteps(item).length).toBeGreaterThan(2);
    }
  });
  it("only calls the phrase safe when someone else took the money", () => {
    for (const item of all) if (said(item).includes("Nothing here shows")) expect(["permission", "message"]).toContain(item.way);
  });
  it("never lets a hacked device be used for the rescue", () => {
    for (const item of all.filter(entry => ["device", "key", "unclear"].includes(causeOf(entry).cause) || causeOf(entry).also === "device")) expect(causeSteps(item)[0][0]).toContain("Turn off the internet");
  });
  it("isn't shared, and keeps strange input out", () => {
    expect(shareContent(facts(sweep))).toBeNull();
    const clean = cleanFacts({ kind: "cause", network: "Base <b>", way: "magic", self: "maybe", wallets: ["one"], happened: ["typed", "evil", 4], coins: -3, minutes: "x" });
    expect(clean).toMatchObject({ way: "unread", self: null, wallets: null, happened: ["typed"], coins: 0, minutes: null });
    expect(cleanCause({}).happened).toBeNull();
    expect(describeFacts(facts({ ...sweep, wallets: "one", happened: ["typed"] }))).toContain('"todo":["Make a new wallet');
  });
});

const W = "0x" + "a1".repeat(20), THIEF = "0x" + "b2".repeat(20), APP = "0x" + "c3".repeat(20), T = 1_000_000;
const row = (over: Partial<HistoryRow>): HistoryRow => ({ id: "x" + Math.random(), time: T, network: "eth", own: true, lost: [], met: [], approved: null, ...over });
const pays = (to: string, coin: string, time: number, network = "eth") => row({ time, network, lost: [{ coin, to }], met: [to] });

describe("reading the history", () => {
  it("counts what the thief took, not what the owner saved later", () => {
    const rows = [pays(THIEF, "usdt", T + 60, "bsc"), pays(THIEF, "bnb", T + 200, "bsc"), pays(THIEF, "eth", T + 240), pays("0x" + "d4".repeat(20), "nft", T + 9_000), row({ time: T + 30, own: false, lost: [{ coin: "spam", to: THIEF }] })];
    const found = aroundTheft(rows, { id: "theft", time: T, to: [THIEF] });
    expect([found.coins.size, found.networks.size, found.times.size, found.minutes]).toEqual([3, 2, 3, 4]);
  });
  it("leaves out people this wallet already paid", () => {
    expect(aroundTheft([pays(APP, "usdc", T - 90_000), pays(APP, "usdc", T + 60)], { id: "theft", time: T, to: [THIEF] }).times.size).toBe(0);
  });
  it("spots a lookalike", () => {
    // A well-known case: a test payment to the first, and an hour later 1,155 WBTC to the second.
    const real = "0xd9a1b0b1e1ae382dbdc898ea68012ffcb2853a91", fake = "0xd9a1c3788d81257612e2581a6ea0ada244853a91";
    expect(looksLike(real, fake)).toBe(true);
    expect(aroundTheft([pays(real, "eth", T - 4_600)], { id: "theft", time: T, to: [fake] }).lookalike).toBe(true);
    expect([looksLike(real, real.toUpperCase().replace("0X", "0x")), looksLike(W, THIEF), looksLike("0xd9a1" + "0".repeat(36), fake)]).toEqual([false, false, false]);
    expect(looksLike("9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM", "9WzD1111111111111111111111111111111111111AWWM")).toBe(true);
  });
  it("reads the public index without its spam", () => {
    const entry = (over: object) => ({ id: "0xAB", time_at: 5.7, chain: "bsc", tx: { from_addr: W, status: 1 }, sends: [{ to_addr: THIEF, token_id: "bsc", amount: 2 }], receives: [], ...over });
    const rows = indexRows({ history_list: [entry({}), entry({ is_scam: true }), entry({ project_id: "bsc_pancakeswap" }), entry({ receives: [{ from_addr: APP, token_id: "0x1", amount: 1 }] }), entry({ tx: { from_addr: THIEF, status: 1 }, token_approve: { spender: APP, token_id: "0xCC", value: 9 } })] }, W);
    expect(rows.map(item => [item.own, item.lost.length])).toEqual([[true, 1], [true, 0], [true, 0], [false, 1]]);
    expect(rows[3].approved).toEqual({ spender: APP, coin: "0xcc" });
  });
});

const move = (over: Partial<IncidentTransfer> = {}): IncidentTransfer => ({ instruction: "log 5", asset: "token", mint: APP, amount: "5", source: W, destination: THIEF, authorityType: "unknown", ...over });
const report = (over: Partial<IncidentReport> = {}): IncidentReport => ({ network: "ethereum", networkLabel: "", explorerBase: "", nativeSymbol: "ETH", signature: "0x1", wallet: null, walletObserved: false, status: "success", slot: 1, time: T, feePayer: W, fee: "0", signers: [W], transfers: [move()], approvals: [], balances: [], notes: [], ...over });

describe("who signed it", () => {
  const grant = (instruction: string) => [{ instruction, action: "allowance" as const, account: APP, owner: W, target: THIEF, amount: "5" }], stranger = { feePayer: THIEF, signers: [THIEF] };
  it("tells a payment from a call to an app", () => {
    expect(evmWay(report(), W, "0xa9059cbb" + "0".repeat(128), false)).toBe("sent");
    expect(evmWay(report(), W, "0x", false)).toBe("sent");
    expect(evmWay(report(), W, "0x12aa3caf", false)).toBe("signed");
  });
  it("doesn't blame an attached contract for a payment the wallet sent itself", () => {
    expect(evmWay(report(), W, "0xa9059cbb", true)).toBe("sent");
    expect(evmWay(report(stranger), W, "0x", true)).toBe("attached");
    expect(evmWay(report({ attachedContract: APP }), W, "0x", false)).toBe("attached");
  });
  it("tells an old permission from a signed message", () => {
    expect(evmWay(report({ ...stranger, transfers: [move({ authorityType: "transfer-from" })] }), W, "0x23b872dd", false)).toBe("permission");
    expect(evmWay(report({ ...stranger, approvals: grant("log 4") }), W, "0xac9650d8", false)).toBe("message");
    // This token logs what is left of the permission, after the transfer.
    expect(evmWay(report({ ...stranger, approvals: grant("log 6") }), W, "0x23b872dd", false)).toBe("permission");
    expect(evmWay(report(stranger), W, "0xac9650d8" + "d505accf" + "0".repeat(24) + W.slice(2), false)).toBe("message");
  });
  it("reads Solana too", () => {
    const simple = ["11111111111111111111111111111111"], on = (over: Partial<IncidentReport>) => report({ network: "solana", ...over });
    expect(solanaWay(on({}), simple, W)).toBe("sent");
    expect(solanaWay(on({}), [...simple, "SomeProgram"], W)).toBe("signed");
    expect(solanaWay(on({ transfers: [move({ mint: "a" }), move({ mint: "b" }), move({ mint: "c" })] }), simple, W)).toBe("signed");
    expect(solanaWay(on(stranger), simple, W)).toBe("permission");
  });
});

describe("who else was hit", () => {
  const on = (over: Partial<IncidentReport>) => report({ network: "solana", feePayer: THIEF, signers: [THIEF, W], transfers: [move({ sourceOwner: W, destinationOwner: THIEF, source: "a", destination: "b" })], ...over });
  it("counts a wallet that signed while the one who got the money paid the fee", () => {
    expect(emptiedBy(on({}), THIEF)).toBe(W);
    // The owner paid the fee: this can be an ordinary payment.
    expect(emptiedBy(on({ feePayer: W }), THIEF)).toBeNull();
    expect(emptiedBy(on({ signers: [THIEF] }), THIEF)).toBeNull();
    expect(emptiedBy(on({ status: "failed" }), THIEF)).toBeNull();
    // A service that pays the fee for someone else's payment.
    expect(emptiedBy(on({ transfers: [move({ sourceOwner: W, destinationOwner: APP, source: "a", destination: "c" })] }), THIEF)).toBeNull();
  });
  it("reads the closest ones first and fills up from the longer side", () => {
    expect(nearest(["b1", "b2"], ["a1", "a2", "a3", "a4"], 5)).toEqual(["a1", "b1", "a2", "b2", "a3"]);
    expect(nearest(["b1", "b2", "b3"], [], 2)).toEqual(["b1", "b2"]);
  });
  it("says how many, and that it's a minimum", () => {
    expect(said(facts({ ...sweep, others: 11, wallets: "one", happened: ["none"] }))).toContain("at least {0} other wallets");
    expect(said(facts({ ...sweep, others: 0, wallets: "one", happened: ["none"] }))).not.toContain("in the same way");
  });
});

describe("POST /api/terminal/cause", () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
  const call = async (id: unknown, key = "test-cause-secret") => {
    vi.stubEnv("SOLSHIELD_API_SECRET", "test-cause-secret");
    const mock = vi.fn(async () => Response.json({ jsonrpc: "2.0", id: 1, result: null })); vi.stubGlobal("fetch", mock);
    const { POST } = await import("../src/app/api/terminal/cause/route");
    return { mock, response: await POST(new Request("http://localhost:3000/api/terminal/cause", { method: "POST", headers: { "Content-Type": "application/json", "x-solshield-api-key": key }, body: JSON.stringify({ id }) })) };
  };
  it("says when it can't find the transaction", async () => {
    expect(await (await call("0x" + "9".repeat(64))).response.json()).toEqual({ evidence: null, reason: "missing" });
  });
  it("asks nobody about anything but a transaction", async () => {
    for (const id of [W, "hello", null]) { const { response, mock } = await call(id); expect(response.status).toBe(400); expect(mock).not.toHaveBeenCalled(); }
    expect((await call("0x" + "9".repeat(64), "wrong")).response.status).toBe(401);
  });
});
