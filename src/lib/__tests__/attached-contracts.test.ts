import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { summarizeAttachedContracts } from "../attached-contracts";
import { parseEip7702Code, type Eip7702ChainStatus } from "../eip7702-inspector";
import { analyzeEvmIncident } from "../evm-incident";
import { EVM_CHAINS } from "../evm-security";
import { attestIncidentReceipt, verifiedIncidentReceipt } from "../incident-share-proof";
import { walletText } from "../../app/wallet-incident/wallet-copy";

const WALLET = "0x1111111111111111111111111111111111111111";
const UNKNOWN = "0xdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef";
const METAMASK = "0x63c0c19a282a1b52b07dd5a65b58948a07dae32b";
const RELAYER = "0x2222222222222222222222222222222222222222";

const status = (chainName: string, code: string, reachable = true): Eip7702ChainStatus => ({
  chainKey: chainName.toLowerCase(), chainId: 1, chainName, explorerUrl: "https://" + chainName.toLowerCase() + ".example",
  reachable, nonce: 0, parsed: parseEip7702Code(code),
});
const attached = (contract: string) => "0xef0100" + contract.slice(2);
const summarize = (...statuses: Eip7702ChainStatus[]) => summarizeAttachedContracts({ walletAddress: WALLET, statuses });

describe("contracts attached to a wallet", () => {
  it("groups one unrecognized contract across networks", () => {
    const result = summarize(status("Base", attached(UNKNOWN)), status("Polygon", attached(UNKNOWN)), status("Ethereum", "0x"));
    expect(result.unrecognized).toHaveLength(1);
    expect(result.unrecognized[0]).toMatchObject({ contract: UNKNOWN, name: null });
    expect(result.unrecognized[0].networks.map(network => network.name)).toEqual(["Base", "Polygon"]);
    expect(result.recognized).toEqual([]);
    expect(result).toMatchObject({ checked: 3, unreachable: 0 });
  });

  it("does not warn about a wallet provider's own contract", () => {
    const result = summarize(status("Ethereum", attached(METAMASK)));
    expect(result.unrecognized).toEqual([]);
    expect(result.recognized[0].name).toContain("MetaMask");
  });

  it("keeps the warning when a recognized contract is attached elsewhere", () => {
    const result = summarize(status("Ethereum", attached(METAMASK)), status("Base", attached(UNKNOWN)));
    expect(result.unrecognized.map(item => item.contract)).toEqual([UNKNOWN]);
    expect(result.recognized).toHaveLength(1);
  });

  it("counts networks that did not answer instead of calling them clean", () => {
    expect(summarize(status("Ethereum", "0x"), status("Base", "0x", false))).toMatchObject({ checked: 1, unreachable: 1, unrecognized: [] });
  });

  it("ignores ordinary contracts and cleared delegations", () => {
    const result = summarize(status("Ethereum", "0x6080604052"), status("Base", "0xef0100" + "0".repeat(40)));
    expect(result).toMatchObject({ unrecognized: [], recognized: [], checked: 2 });
  });
});

describe("transactions that attach a contract", () => {
  const hash = "0x" + "a".repeat(64);
  const read = (authorizationList: unknown, type = "0x4") => analyzeEvmIncident(hash, EVM_CHAINS.base, {
    transaction: { hash, type, from: RELAYER, to: WALLET, input: "0x780469bb", value: "0x0", blockHash: "0x" + "b".repeat(64), blockNumber: "0x1", authorizationList },
    receipt: { transactionHash: hash, status: "0x1", blockNumber: "0x1", gasUsed: "0x5208", effectiveGasPrice: "0x1", logs: [] },
    time: 1,
  } as unknown as Parameters<typeof analyzeEvmIncident>[2], WALLET);

  it("names the unrecognized contract on the receipt", () => {
    expect(read([{ chainId: "0x2105", address: UNKNOWN, nonce: "0x1" }]).attachedContract).toBe(UNKNOWN);
  });

  it("stays quiet for recognized contracts, removals and ordinary transactions", () => {
    expect(read([{ chainId: "0x2105", address: METAMASK, nonce: "0x1" }]).attachedContract).toBeUndefined();
    expect(read([{ chainId: "0x2105", address: "0x" + "0".repeat(40), nonce: "0x1" }]).attachedContract).toBeUndefined();
    expect(read(undefined, "0x2").attachedContract).toBeUndefined();
  });

  it("keeps the finding inside the signed receipt used for sharing", () => {
    const before = process.env.SOLSHIELD_API_SECRET;
    process.env.SOLSHIELD_API_SECRET = "test-only";
    try {
      const signed = JSON.parse(JSON.stringify(attestIncidentReceipt(read([{ chainId: "0x2105", address: UNKNOWN, nonce: "0x1" }]))));
      expect(verifiedIncidentReceipt(signed)?.attachedContract).toBe(UNKNOWN);
      expect(verifiedIncidentReceipt({ ...signed, attachedContract: METAMASK })).toBeNull();
    } finally {
      if (before === undefined) delete process.env.SOLSHIELD_API_SECRET; else process.env.SOLSHIELD_API_SECRET = before;
    }
  });
});

it("translates every line of the warning", () => {
  const source = readFileSync(new URL("../../app/wallet-incident/AttachedContractNotice.tsx", import.meta.url), "utf8");
  const lines = [...source.matchAll(/\bt\("([^"]+)"/g)].map(match => match[1]);
  expect(lines.length).toBeGreaterThan(10);
  // "Contract" and "Wallet" are spelled the same in some languages.
  for (const line of lines.filter(line => !["Contract", "Wallet"].includes(line))) {
    for (const lang of ["id", "nl", "fr"] as const) expect(walletText(lang, line), lang + ": " + line).not.toBe(line);
  }
});
