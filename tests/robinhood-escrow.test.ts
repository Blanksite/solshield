import { describe, expect, it, vi } from "vitest";
import { parseBuildCheckInput } from "../src/lib/buildcheck/input-parser";
import { attachEscrowClaims, collectRobinhoodEscrow } from "../src/lib/buildcheck/robinhood-escrow";
import type { BuildCheckReport } from "../src/lib/buildcheck/types";

const escrow = "0x0757c1c8180dfac066d6596421150a53d84545bd";
const usdg = "0x5fc5360d0400a0fd4f2af552add042d716f1d168";
const token = "0xcbacbb43819a29f4d864a6b9de51e9be1f244210";
const client = "0x" + "a".repeat(40);
const worker = "0x" + "b".repeat(40);
const fund = "0x6782796622cc94fe81fdeb5f13a571f0536c6a673c8e1b61f692aacf0e0f2d0e";
const assigned = "0x6d9400c77bd5f18f64fd64198f82de05854b956caf8412288278cf378bf3a420";
const paid = "0x69dc5b5b0868890e5d51ac77964293ac42461990f49816061b0e058819f37e9e";
const refunded = "0xa29cbf249cfa7f4623dd9da8fb1b5a81ce77895327f92a86a8539d4b823333a6";
const transfer = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const hash = (ch: string) => "0x" + ch.repeat(64);
const word = (a: string) => "0x" + a.slice(2).padStart(64, "0");
const quantity = (n: number) => "0x" + n.toString(16);
type Log = { address: string; topics: string[]; data: string; transactionHash: string; blockNumber: string; logIndex: string; removed?: boolean };
type Receipt = { transactionHash: string; status: string; blockNumber: string; blockHash: string; logs: Log[]; to: string };

function fixture() {
  function make(ch: string, job: string, event: string, raw: number, account: string): Receipt {
    const i = Number(ch);
    const tx = hash(ch);
    const data = word(quantity(raw));
    const common = { transactionHash: tx, blockNumber: quantity(100 + i), logIndex: "0x1" };
    const jobLog = { ...common, address: escrow, topics: [event, job, word(account)],
      data: event === fund ? data + "0".repeat(192) : event === assigned ? "0x" : data };
    const [from, to] = event === fund ? [account, escrow] : [escrow, account];
    return { transactionHash: tx, status: "0x1", to: worker, blockNumber: common.blockNumber, blockHash: hash(ch), logs: [
      ...(event === assigned ? [] : [{ ...common, logIndex: "0x0", address: usdg, topics: [transfer, word(from), word(to)], data }]),
      jobLog,
    ] };
  }
  const list = [make("1", hash("e"), fund, 1000000, client), make("2", hash("e"), assigned, 0, worker),
    make("3", hash("e"), paid, 1000000, worker), make("4", hash("f"), fund, 3200000, client), make("5", hash("f"), refunded, 3200000, client)];
  const index = list.map(tx => structuredClone(tx.logs.at(-1)!));
  const config = { network: "mainnet", chainId: 4663, usdg, token: { address: token }, contracts: { escrow } };
  const state = { index, list, config, chain: "0x1237", final: 110, decimals: word("0x6"), reorg: "", failed: false };
  const read = vi.fn<typeof fetch>(async (input, init) => {
    const url = String(input);
    if (url === "https://pyraagent.com/api/config") return Response.json(config);
    expect(url).toBe("https://robinhood.rpc.pinax.network");
    expect(init?.redirect).toBe("error");
    const batch = JSON.parse(String(init?.body)) as { id: number; method: string; params: unknown[] }[];
    expect(batch.length).toBeLessThanOrEqual(12);
    return Response.json(batch.map(({ id, method, params }) => {
      if (state.failed) return { id, error: { code: -32000 } };
      let result: unknown;
      if (method === "eth_chainId") result = state.chain;
      else if (method === "eth_getLogs") {
        expect(params[0]).toMatchObject({ address: escrow });
        result = state.index.filter(log => log.topics[0] === (params[0] as { topics: string[] }).topics[0]);
      } else if (method === "eth_call") {
        expect(params[1]).toBe(quantity(state.final));
        result = state.decimals;
      }
      else if (method === "eth_getTransactionReceipt") result = state.list.find(item => item.transactionHash === params[0]);
      else if (params[0] === "finalized") result = { number: quantity(state.final) };
      else if (method === "eth_getBlockByNumber") result = { number: params[0], timestamp: "0x6b0945b4",
        hash: params[0] === state.reorg ? hash("a") : state.list.find(item => item.blockNumber === params[0])?.blockHash };
      else throw new Error("Unexpected RPC method");
      return { id, result };
    }).reverse());
  });
  return { state, read, scan: () => collectRobinhoodEscrow(parseBuildCheckInput("https://pyraagent.com/"), read) };
}

describe("Robinhood escrow funding and settlement", () => {
  it("requires the project configuration and independently matches two jobs to canonical receipt transfers and roles", async () => {
    const { scan, read } = fixture();
    const result = await scan();
    expect(read).toHaveBeenCalledTimes(4);
    expect(result?.jobs.map(j => [j.action, j.matched, j.funding?.amountRaw, j.settlement.account])).toEqual([
      ["refund", true, "3200000", client], ["release", true, "1000000", worker],
    ]);
    expect(result?.jobs[1].assignmentHash).toBe(hash("2"));
    const report = { claimsVsProof: [] } as unknown as BuildCheckReport;
    attachEscrowClaims(report, result);
    attachEscrowClaims(report, result);
    expect(report.claimsVsProof).toHaveLength(4);
    expect(report.claimsVsProof[0]).toMatchObject({ status: "VERIFIED", source: { url: "https://robinhoodchain.blockscout.com/tx/" + hash("5") } });
    expect(report.claimsVsProof[0].evidence).toContain("3.20 USDG");
  });
  it.each([
    ["failed transaction", s => { s.list[4].status = "0x0"; }],
    ["wrong asset", s => { s.list[4].logs[0].address = token; }],
    ["wrong escrow emitter", s => { s.list[4].logs[1].address = client; }],
    ["wrong transfer amount", s => { s.list[4].logs[0].data = word("0x1"); }],
    ["wrong recipient", s => { s.list[4].logs[0].topics[2] = word(worker); }],
    ["wrong chain block", s => { s.reorg = s.list[4].blockNumber; }],
    ["future block", s => { s.final = 104; }],
    ["duplicate transfer", s => { s.list[4].logs.push(s.list[4].logs[0]); }],
    ["offsetting return", s => { const [transfer] = s.list[4].logs; s.list[4].logs.push({
      ...transfer, topics: [transfer.topics[0], transfer.topics[2], transfer.topics[1]],
    }); }],
    ["other job ID", s => { s.list[4].logs[1].topics[1] = hash("d"); }],
  ] satisfies [string, (s: ReturnType<typeof fixture>["state"]) => void][])("does not verify a refund from a %s", async (_label, mutate) => {
    const { state, scan } = fixture(); mutate(state);
    expect((await scan())?.jobs.map(j => j.action)).toEqual(["release"]);
  });
  it("reports a verified transfer as a partial trace when funding is outside the sample or the worker assignment disagrees", async () => {
    const { state, scan } = fixture();
    state.index.splice(3, 1);
    state.list[1].logs[0].topics[2] = word(client);
    const result = await scan();
    expect(result?.jobs.map(j => [j.action, j.matched])).toEqual([["refund", false], ["release", false]]);
    const report = { claimsVsProof: [] } as unknown as BuildCheckReport;
    attachEscrowClaims(report, result);
    expect(report.claimsVsProof[0].status).toBe("MIXED");
  });
  it.each(["chain", "asset", "mint", "escrow", "decimals", "transport"])("marks an unavailable %s as an evidence gap", async kind => {
    const { state, scan } = fixture();
    if (kind === "chain") state.chain = "0xb626";
    if (kind === "mint") state.config.token.address = worker;
    if (kind === "asset") state.config.usdg = token;
    if (kind === "escrow") state.config.contracts.escrow = client;
    if (kind === "decimals") state.decimals = word("0x12");
    if (kind === "transport") state.failed = true;
    expect(await scan()).toMatchObject({ jobs: [], status: "unavailable" });
  });
  it("never requests data for a cloned site, an unrelated contract or the same address on a foreign chain", async () => {
    const { read } = fixture();
    for (const raw of ["https://pyraagent.com.example.net", worker, "https://dexscreener.com/base/" + token,
      "https://dexscreener.com.example.org/robinhood/" + token, "https://robinhoodchain.blockscout.com.example.org/address/" + token]) {
      expect(await collectRobinhoodEscrow(parseBuildCheckInput(raw), read)).toBeUndefined();
    }
    expect(read).not.toHaveBeenCalled();
    expect((await collectRobinhoodEscrow(parseBuildCheckInput(token), read))?.jobs).toHaveLength(2);
  });
});
