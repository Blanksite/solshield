import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { addressKind, isMint } from "../src/lib/address-kind";
import { looksLikeSecret, readTerminalInput } from "../src/lib/wallet-terminal";

const script = readFileSync("public/evidence/demo.js", "utf8"), home = readFileSync("public/evidence/home.html", "utf8");
const cut = (from: string, to: string) => script.slice(script.indexOf(from), script.indexOf(to, script.indexOf(from)));
// The front page has no build step, so its rules are plain functions in the page's own script.
const page = new Function(cut("function isSolanaAddress", "function setupLandingWallet") + cut("const EXPLORERS", "function refuseSecret") + "return { readPaste, looksLikeSecret };")() as {
  readPaste: (text: string) => { kind: string; text?: string }; looksLikeSecret: (text: string) => boolean;
};
const MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", WALLET = "0x742d35Cc6634C0532925a3b844Bc454e4438f44e";
const SOL_TX = "53ZVZEduFK3tD9FLRwXuyyfD51GhvoitFcg757vJK79th3WbCpjjjy4HTGhjNgKBo6Brx3G2AXwMvuMRHziU66E3", EVM_TX = "0x0095773b4e948d686889533ba97ceec911b6df8c129e729371b0307fa6e28681";
const PHRASE = "apple river stone cloud tiger piano lemon anchor violin rocket desert planet";

describe("the box on the front page", () => {
  it.each([
    [MINT, "coin"], [WALLET, "coin"], ["https://solscan.io/account/" + MINT, "coin"], ["https://etherscan.io/address/" + WALLET + "#code", "coin"],
    [SOL_TX, "transaction"], [EVM_TX, "transaction"], ["https://solscan.io/tx/" + SOL_TX, "transaction"], ["etherscan.io/tx/" + EVM_TX, "transaction"],
    ["https://arc.fun", "link"], ["github.com/0xPlaygrounds/rig", "link"], ["https://x.com/arcdotfun/status/1880000000000000000", "link"], ["https://solscan.io/token/" + MINT, "link"],
    ["vitalik.eth", "question"], ["is my wallet safe?", "question"], ["0x742d35Cc66", "question"], ["   ", "empty"],
    [PHRASE, "secret"], [EVM_TX.slice(2), "secret"], ["[" + Array(64).fill("17").join(",") + "]", "secret"],
  ])("reads %s as %s", (text, kind) => expect(page.readPaste(text).kind).toBe(kind));
  it("takes the address out of a wallet page", () => {
    expect(page.readPaste("https://etherscan.io/address/" + WALLET + "?a=1").text).toBe(WALLET);
    expect(page.readPaste("https://solscan.io/account/" + MINT).text).toBe(MINT);
  });
  it("refuses the same secrets as the terminal", () => {
    for (const text of [PHRASE, PHRASE.split(" ").slice(0, 11).join(" "), EVM_TX.slice(2), EVM_TX, "please check if my wallet was hacked and tell me what to do", MINT]) expect(page.looksLikeSecret(text)).toBe(looksLikeSecret(text));
    const words = /"the and are[^;]+send sent"/, terminal = readFileSync("src/lib/wallet-terminal.ts", "utf8");
    expect(script.match(words)?.[0].replace(/\s+/g, "")).toBe(terminal.match(words)?.[0].replace(/\s+/g, ""));
  });
  it("hands the terminal only what it can read", () => {
    for (const text of [SOL_TX, EVM_TX, "https://solscan.io/tx/" + SOL_TX]) expect(readTerminalInput(text).kind).toBe("transaction");
    expect(readTerminalInput("vitalik.eth").kind).toBe("name");
  });
  it("never puts a wallet or transaction in a link", () => {
    expect(cut("function openTerminal", "const openBuildCheck")).toContain('new URL("/terminal", localApp)');
    expect(cut("function openTerminal", "const openBuildCheck")).not.toMatch(/encodeURIComponent|\?|#/);
  });
  it("has every new line in four languages", () => {
    const copy = new Function("window", readFileSync("public/evidence/translations.js", "utf8") + "return window.solshieldLandingCopy;")({}) as Map<string, Record<string, string>>;
    const part = (from: string, to: string) => home.slice(home.indexOf(from), home.indexOf(to, home.indexOf(from)));
    const text = [part('<div class="intro">', "</section>"), part('<section class="case"', "</section>")].join("").replace(/<svg[\s\S]*?<\/svg>/g, "").split(/<[^>]*>/).map(line => line.trim()).filter(Boolean);
    const spoken = [...script.matchAll(/"([A-Z][^"\n]{8,}[.…])"/g)].map(match => match[1]);
    const same = /^(?:→|Solana|Ethereum|Built in Venice|\d\d:\d\d UTC)$/;
    for (const line of [...text, ...spoken].filter(line => !same.test(line))) for (const lang of ["id", "nl", "fr"]) expect(copy.get(line)?.[lang], line + " " + lang).toBeTruthy();
  });
});

describe("coin or wallet", () => {
  const TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", NEW = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
  const account = (owner: string, size: number, type?: number) => { const bytes = Buffer.alloc(size); if (type !== undefined) bytes[165] = type; return { owner, data: [bytes.toString("base64"), "base64"] }; };
  afterEach(() => vi.unstubAllGlobals());
  it("knows a mint from an account that holds coins", () => {
    expect(isMint(account(TOKEN, 82))).toBe(true);
    expect(isMint(account(NEW, 300, 1))).toBe(true);
    expect(isMint(account(TOKEN, 165))).toBe(false);
    expect(isMint(account(NEW, 300, 2))).toBe(false);
    expect(isMint(account("11111111111111111111111111111111", 0))).toBe(false);
    expect(isMint(null)).toBe(false);
  });
  const answer = (reply: (method: string) => unknown) => vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => Response.json({ jsonrpc: "2.0", id: 1, ...reply(JSON.parse(String(init.body)).method) as object }));
  it("asks the network", async () => {
    answer(() => ({ result: "0x" + "6".padStart(64, "0") }));
    expect(await addressKind("evm", WALLET)).toBe("coin");
    answer(() => ({ result: "0x" }));
    expect(await addressKind("evm", WALLET)).toBe("wallet");
    answer(() => ({ result: { value: account(TOKEN, 82) } }));
    expect(await addressKind("solana", MINT)).toBe("coin");
    answer(() => ({ result: { value: null } }));
    expect(await addressKind("solana", MINT)).toBe("wallet");
  });
});
