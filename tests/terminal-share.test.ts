import { describe, expect, it } from "vitest";
import { shareContent } from "../src/lib/terminal-share";
import { cleanFacts, emptyWalletFacts, type LinkFacts, type TerminalFacts, type WalletFacts } from "../src/lib/wallet-terminal";
import catalog from "../src/lib/tool-messages.json";

const EVM = "0x71C7656EC7ab88b098defB751B7401B5f6d8976F", MINT = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const wallet: WalletFacts = { ...emptyWalletFacts("evm"), attachedChecked: true, transactions: 10, checked: ["Ethereum", "Base"], permissions: 3, unlimited: 2 };
const link: LinkFacts = { kind: "link", host: "claim-reward.example", status: "UNVERIFIED", brand: null, movedTo: null, sharedHost: null, ageDays: 4000, usesName: null, reported: false, read: "page", asks: [], page: { title: "My page", about: "", text: "" } };
const coin = cleanFacts({ kind: "token", network: "Solana", name: "Bonk", symbol: "BONK", signs: [], sellTested: true, traded: true, liquidityUsd: 600_000, marketDays: 1400 })!;
const image = (change: object) => cleanFacts({ kind: "image", risk: "high", trick: "FAKE_SUPPORT_DM", links: [], ...change })!;
const tx = (change: object) => cleanFacts({ kind: "transaction", network: "Ethereum", status: "success", taken: [{ amount: "4,990", token: "USDT" }], ...change })!;
const texts = (facts: TerminalFacts) => { const card = shareContent(facts)!; return JSON.stringify([card.subject, card.title, card.points]); };

describe("the picture people share", () => {
  it("never shows whose wallet or which transaction it was", () => {
    expect(shareContent(wallet)?.subject).toEqual(["A wallet, address hidden"]);
    expect(shareContent(wallet, EVM)?.address).toBeNull();
    expect(shareContent(tx({}), EVM)?.address).toBeNull();
    const named = { ...wallet, attachedUnknown: ["Base " + EVM], unlimited: 0 };
    expect(texts(named)).not.toContain(EVM);
    expect(texts({ ...link, page: { title: "Pay " + EVM, about: "", text: "" } })).not.toContain(EVM);
  });

  it("shows a token's own address, because anyone can copy a name", () => {
    expect(shareContent(coin, MINT)).toMatchObject({ subject: ["{0}", "Bonk (BONK), Solana"], address: MINT, level: "clear" });
  });

  it("keeps the warning on every calm result, so it can't be used as a stamp of approval", () => {
    const last = (facts: TerminalFacts) => shareContent(facts)!.points.at(-1)![0];
    expect(last(coin)).toBe("We look for traps, not at the price. It can still lose all its value.");
    expect(shareContent(link)?.level).toBe("clear");
    expect(last(link)).toBe("We only read this one page. That doesn’t make the whole site safe.");
    expect(last(image({ risk: "low", trick: null }))).toBe("A picture doesn’t show everything, so this is no guarantee.");
    const calm = shareContent({ ...wallet, permissions: 0, unlimited: 0 })!;
    expect(calm.level).toBe("clear");
    expect(calm.points.length).toBeGreaterThan(0);
  });

  it("leads with the most important reason and what to do", () => {
    const card = shareContent({ ...link, reported: true })!;
    expect(card).toMatchObject({ level: "danger", subject: ["{0}", "claim-reward.example"], title: ["This is a reported scam"] });
    expect(card.points).toEqual([["This link is on a public list of scam sites."], ["Don’t open it and don’t connect your wallet there."]]);
  });

  it("offers no picture for a recovery phrase or an unfinished check", () => {
    expect(shareContent(image({ secret: true }))).toBeNull();
    expect(shareContent(image({ risk: "unread" }))).toBeNull();
    expect(shareContent({ ...wallet, attachedChecked: false, permissions: 0, unlimited: 0 })).toBeNull();
    expect(shareContent(emptyWalletFacts("evm"))).toBeNull();
    expect(shareContent(tx({ status: "pending" }))).toBeNull();
  });

  it("has a translation for everything on it", () => {
    const extra = ["Share result", "Send it", "Copy picture", "Save picture", "Check yours: {0}", "Close", "Making your picture…", "A token on {0}"];
    for (const facts of [wallet, coin, link, tx({}), image({})]) for (const [text] of [shareContent(facts)!.subject, shareContent(facts)!.title, ...shareContent(facts)!.points]) if (text !== "{0}") expect(Object.keys(catalog), text).toContain(text);
    for (const text of extra) expect(Object.keys(catalog), text).toContain(text);
  });
});
