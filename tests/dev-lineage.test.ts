import { PublicKey, type ParsedTransactionWithMeta } from "@solana/web3.js";
import bs58 from "bs58";
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  analyzeDevLineage, explainLineage, extractDeployedTokensFromTxs, findTokenMaker, isPlainExplanation, judgeLineage, LineageInputError,
  type DeployedTokenInfo, type FundingEdge, type LineageNode, type TokenMaker,
} from "../src/lib/dev-lineage";
import catalog from "../src/lib/tool-messages.json";

const WALLET = "Edwc4wHn1bfPHLfMu5SeydhwDKeuJwVSAuFfbgZ7aLqJ", FUNDER = "86xCnPeV69n6t3DnyGvkKobf9FdN2H9oiVDdaMpo2MMY";
const MINT = "CMYb1BRKQyJBVRkrFdATB14PM62JbULzHsgbozGs2Sqx";
const PUMP = "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P";

const token = (i: number): DeployedTokenInfo => ({ mint: "mint" + i, name: null, symbol: null, deploySlot: i, deployTxSignature: "sig" + i, deployBlockTime: null, deployPlatform: "Pump.fun" });
function node(change: Partial<LineageNode> = {}, tokens = 0): LineageNode {
  return {
    wallet: WALLET, depth: 0, isCex: false, cexLabel: null, isKnownProgram: false, deployedTokens: Array.from({ length: tokens }, (_, i) => token(i)), totalDeployedTokenCount: tokens,
    fundedBy: [], fundedWallets: [], solBalanceLamports: 0, solBalance: 0, history: "full", transactionsFound: 20, transactionsRead: 20, ...change,
  };
}
const edge = (change: Partial<FundingEdge> = {}): FundingEdge => ({ from: FUNDER, to: WALLET, amountSol: 1, amountLamports: 1e9, txSignature: "s", slot: 1, blockTime: 1, isCex: false, cexLabel: null, ...change });
const known = (made: number | null, reachedMarket: number | null = null, launchpad: string | null = "pump.fun") => ({ made, reachedMarket, launchpad });
const texts = (lines: [string, ...unknown[]][]) => lines.map(([text]) => text).join("\n");

afterEach(() => vi.restoreAllMocks());

describe("Dev Lineage: the verdict", () => {
  test("missing data is never good news", () => {
    for (const history of ["none", "part"] as const) {
      const result = judgeLineage([node({ history, transactionsRead: history === "none" ? 0 : 12 })], [], null);
      expect(result.level).toBe("UNKNOWN");
      expect(result.made).toBeNull();
      expect(texts(result.points)).toMatch(/couldn’t see any transactions|could only read/);
    }
    expect(judgeLineage([], [], null).level).toBe("UNKNOWN");
  });

  test("a wallet with a full history and no tokens says exactly that", () => {
    const result = judgeLineage([node()], [], null);
    expect(result.title).toEqual(["This wallet hasn’t made any tokens"]);
    expect(result.points).toEqual([]);
  });

  test("one token is a calm answer that still warns about throwaway wallets", () => {
    const result = judgeLineage([node({ history: "none" })], [], known(1, 1, "raydium-launchlab"));
    expect(result.level).toBe("NO_PATTERN");
    expect(result.title).toEqual(["This wallet has made only 1 token"]);
    expect(texts(result.points)).toContain("Scammers often use a new wallet for every token");
  });

  test("many tokens are a warning, with the numbers and without an accusation", () => {
    expect(judgeLineage([node()], [], known(3)).level).toBe("SUSPICIOUS");
    const mass = judgeLineage([node({ history: "none" })], [], known(736, 68));
    expect(mass.level).toBe("HIGH_RISK");
    expect(mass.title).toEqual(["This wallet has made {0} tokens", "736"]);
    expect(mass.points[0]).toEqual(["{0} of them grew big enough for the open market. The others haven’t.", 68]);
    expect(texts(mass.points)).toContain("doesn’t prove a scam");
    expect(JSON.stringify(mass)).not.toMatch(/rug|scammer|clean/i);
  });

  test("a company that issues many tokens without a launch page isn't put in the highest group", () => {
    expect(judgeLineage([node({ history: "none" })], [], known(1601, null, null)).level).toBe("SUSPICIOUS");
    // The index doesn't always name the launch page, but tokens that outgrew one prove it was used.
    const unnamed = judgeLineage([node({ history: "none" })], [], known(1910, 13, null));
    expect(unnamed.level).toBe("HIGH_RISK");
    expect(unnamed.points[0][1]).toBe(13);
  });

  test("tokens seen in part of the history are counted as a minimum", () => {
    expect(judgeLineage([node({ history: "part" }, 4)], [], null).title[0]).toBe("This wallet has made at least {0} tokens");
    const one = judgeLineage([node({ history: "part" }, 1)], [], null);
    expect(one.level).toBe("UNKNOWN");
    expect(one.points[0]).toEqual(["We saw it make 1 token."]);
  });

  test("a payer is only called the first one when we saw the wallet open", () => {
    const paid = { fundedBy: [edge()] }, payer = node({ wallet: FUNDER, depth: 1 }, 4);
    expect(texts(judgeLineage([node(paid), payer], [edge()], known(1)).points)).toMatch(/first money[^]*also made at least/);
    expect(texts(judgeLineage([node({ ...paid, history: "part" }), payer], [edge()], known(1)).points)).not.toContain("first money");
    const exchange = edge({ isCex: true, cexLabel: "Binance" });
    expect(texts(judgeLineage([node({ fundedBy: [exchange] })], [exchange], known(1)).points)).toContain("came from an exchange");
  });

  test("a long chain of unknown wallets is normal and raises nothing", () => {
    const chain = [node(), ...["W1", "W2", "W3"].map((wallet, i) => node({ wallet, depth: i + 1 }))];
    expect(judgeLineage(chain, [edge({ from: "W1" }), edge({ from: "W2", to: "W1" }), edge({ from: "W3", to: "W2" })], known(1)).level).toBe("NO_PATTERN");
  });

  test("one wallet that pays for two token makers is a sign, an exchange isn't", () => {
    const nodes = [node({}, 1), node({ wallet: "W1", depth: 1 }, 1)], edges = [edge({ from: "HUB" }), edge({ from: "HUB", to: "W1" })];
    const result = judgeLineage(nodes, edges, known(1));
    expect(result.cabalHub).toBe("HUB");
    expect(result.level).toBe("SUSPICIOUS");
    expect(judgeLineage(nodes, edges.map(item => ({ ...item, isCex: true })), known(1)).cabalHub).toBeNull();
  });

  test("every line has a translation", () => {
    const cases = [
      judgeLineage([node()], [], null), judgeLineage([node({ history: "none" })], [], null), judgeLineage([node({ history: "part" }, 1)], [], null), judgeLineage([node({ history: "part" }, 2)], [], null),
      judgeLineage([node({ history: "part" }, 4)], [], null), judgeLineage([node()], [], known(1)), judgeLineage([node()], [], known(2)), judgeLineage([node()], [], known(90, 4)),
      judgeLineage([node({ fundedBy: [edge()] }, 1), node({ wallet: FUNDER, depth: 1 }, 1)], [edge(), edge({ from: "HUB" }), edge({ from: "HUB", to: FUNDER })], known(1)),
      judgeLineage([node({ fundedBy: [edge()] }), node({ wallet: FUNDER, depth: 1 }, 3)], [edge()], known(1)), judgeLineage([node({ fundedBy: [edge({ cexLabel: "Binance", isCex: true })] })], [], known(1)),
      judgeLineage([node({}, 1), node({ wallet: "W1", depth: 1 }, 1)], [edge({ from: "HUB" }), edge({ from: "HUB", to: "W1" })], known(1)),
    ];
    for (const { title, points, advice } of cases) for (const [text] of [title, ...points, ...advice]) expect(Object.keys(catalog), text).toContain(text);
  });
});

describe("Dev Lineage: finding launches", () => {
  const code = (name: "create" | "buy") => bs58.encode(Uint8Array.from([...(name === "create" ? [24, 30, 200, 40, 5, 28, 7, 119] : [102, 6, 61, 18, 1, 218, 235, 234]), 1, 2, 3]));
  const pumpTx = (name: "create" | "buy") => ({
    meta: { err: null, innerInstructions: [], preBalances: [1], postBalances: [1] },
    transaction: { message: { accountKeys: [{ pubkey: new PublicKey(WALLET) }], instructions: [{ programId: new PublicKey(PUMP), accounts: [new PublicKey(MINT)], data: code(name) }] } },
  }) as unknown as ParsedTransactionWithMeta;
  const run = (name: "create" | "buy") => extractDeployedTokensFromTxs(WALLET, [{ signature: "s", slot: 1, blockTime: null }], new Map([["s", pumpTx(name)]]));

  test("a launch on Pump.fun counts, a purchase there doesn't", () => {
    expect(run("create").map(item => item.mint)).toEqual([MINT]);
    expect(run("buy")).toEqual([]);
  });
});

describe("Dev Lineage: who made a token", () => {
  const answer = (rows: unknown, status = 200) => vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify(rows), { status }));
  const row = { id: MINT, dev: WALLET, name: "SOLSHIELD", symbol: "SHIELD", launchpad: "raydium-launchlab", createdAt: "2026-11-13T16:08:08Z", audit: { devMints: 1, devMigrations: 1 } };

  test("reads the maker and the counts", async () => {
    answer([{ ...row, id: FUNDER, dev: FUNDER }, row]);
    expect(await findTokenMaker(MINT)).toEqual({ mint: MINT, maker: WALLET, name: "SOLSHIELD", symbol: "SHIELD", launchpad: "raydium-launchlab", made: 1, reachedMarket: 1, createdAt: "2026-11-13T16:08:08Z" });
  });

  test("never takes a lookalike, a broken row or an outage for an answer", async () => {
    answer([{ ...row, id: FUNDER }]);
    expect(await findTokenMaker(MINT)).toBeNull();
    answer([{ ...row, dev: "<script>" }]);
    expect(await findTokenMaker(MINT)).toBeNull();
    answer({}, 503);
    expect(await findTokenMaker(MINT)).toBe("unavailable");
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("offline"));
    expect(await findTokenMaker(MINT)).toBe("unavailable");
  });

  test("refuses text that isn't an address before asking anyone", async () => {
    const calls = answer([]);
    for (const bad of ["", "hello", "0x6982508145454Ce325dDbE47a25d4ec3d2311933", MINT + "1"]) await expect(analyzeDevLineage(bad)).rejects.toBeInstanceOf(LineageInputError);
    expect(calls).not.toHaveBeenCalled();
  });
});

describe("Dev Lineage: the explanation", () => {
  test("Venice gets the verdict and the counts, never an address", async () => {
    let sent = "";
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
      sent = String(init?.body);
      return new Response(JSON.stringify({ choices: [{ message: { content: "## Summary\n**This wallet** made 736 tokens." } }] }), { status: 200, headers: { "Content-Type": "application/json" } });
    });
    const verdict = judgeLineage([node({ history: "none" })], [], known(736, 68));
    const maker: TokenMaker = { mint: MINT, maker: WALLET, name: "Toad", symbol: "TOAD", made: 736, reachedMarket: 68, launchpad: "pump.fun", createdAt: null };
    const result = await explainLineage(verdict, [node()], maker, { apiKey: "test-venice-key-1234567890" });
    expect(result?.summary).toBe("Summary\nThis wallet made 736 tokens.");
    expect(JSON.parse(sent).model).toBe("deepseek-v4-1-flash-1214");
    expect(sent).toContain("This wallet has made 736 tokens");
    for (const address of [WALLET, MINT, FUNDER]) expect(sent).not.toContain(address);
  });

  test("a model that writes down its thoughts is never shown", async () => {
    const thoughts = "I need respond to user given instructions. Should explain check crypto wallet to newbie. Use only facts. WhatToDo check holders. Should have 2-4 short sentences.";
    expect(isPlainExplanation(thoughts)).toBe(false);
    expect(isPlainExplanation("x".repeat(901))).toBe(false);
    expect(isPlainExplanation("This wallet has made only one token, SOLSHIELD, but that alone doesn’t prove much. We could read only 34 of its transactions, so older ones may be missing.")).toBe(true);
    expect(isPlainExplanation("Dompet ini telah membuat 1.910 token. Kami hanya bisa membaca 50 transaksinya, jadi token lama bisa saja tidak terlihat.")).toBe(true);
    const models: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
      models.push(JSON.parse(String(init?.body)).model);
      return new Response(JSON.stringify({ choices: [{ message: { content: models.length === 1 ? thoughts : "This wallet has made many tokens before this one." } }] }), { status: 200, headers: { "Content-Type": "application/json" } });
    });
    const verdict = judgeLineage([node({ history: "none" })], [], known(736, 68));
    expect((await explainLineage(verdict, [node()], null, { apiKey: "test-venice-key-1234567890" }))?.summary).toBe("This wallet has made many tokens before this one.");
    expect(models.length).toBe(2);
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(JSON.stringify({ choices: [{ message: { content: thoughts } }] }), { status: 200, headers: { "Content-Type": "application/json" } }));
    expect(await explainLineage(verdict, [node()], null, { apiKey: "test-venice-key-1234567890" })).toBeNull();
  });

  test("without an AI the verdict stands on its own", async () => {
    vi.stubEnv("VENICE_API_KEY", "");
    expect(await explainLineage(judgeLineage([node()], [], known(1)), [node()], null, {})).toBeNull();
    vi.unstubAllEnvs();
  });
});
