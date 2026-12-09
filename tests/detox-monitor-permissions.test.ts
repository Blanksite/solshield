import { describe, expect, it, vi } from "vitest";
import { TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID } from "@solana/spl-token";
import { EVM_CHAINS, PERMIT2_SINGLETON } from "../src/lib/evm-security";
import { fetchLiveEvmSnapshot } from "../src/lib/evm-detox";
import { normalizeWatchTarget, recheckPermissions, snapshotPermissions } from "../src/lib/detox-monitor/permissions";

const owner = "11111111111111111111111111111111";
const mint = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const account = "So11111111111111111111111111111111111111112";
const delegate = "CMYb1BRKQyJBVRkrFdATB14PM62JbULzHsgbozGs2Sqx";
const program = TOKEN_PROGRAM_ID.toBase58();
const solTarget = {network:"solana",address:owner};
const evmTarget = {network:"base",address:"0x"+"12".repeat(20)};
const spender = "0x"+"34".repeat(20), token = "0x"+"56".repeat(20);
const word = (val: bigint) => val.toString(16).padStart(64,"0");
const perm = (kind: string) => ({key:`${kind}:${token}:${spender}`,label:"USDC"});
const solPerm = {key:`spl:${program}:${account}:${mint}:${delegate}`,label:"USDC"};
const tokenAccount = (change: object = {}) => ({owner:program,data:{parsed:{type:"account",info:{
  owner,mint,delegate,delegatedAmount:{amount:"13"},...change,
}}}});
type IO = NonNullable<Parameters<typeof recheckPermissions>[2]>;
type EvmCall = (to: string, data:string, block:unknown) => Promise<unknown>;
function services(opts: {sol?: IO["sol"]; call?: EvmCall; chainId?: string; snapshot?: IO["evmSnapshot"]} = {}): IO {
  return {
    sol: opts.sol ?? (async () => { throw Error("unexpected Solana request"); }),
    evm: async <T>(_urls: string[], method: string, params: unknown[]): Promise<T | null> => {
      const tx = params[0] as {to:string;data:string};
      if (method==="eth_chainId") return (opts.chainId ?? EVM_CHAINS.base.chainIdHex) as T;
      if (method==="eth_blockNumber") return "0x81" as T;
      if (method!=="eth_call" || !opts.call) throw Error("unexpected EVM request");
      return (await opts.call(tx.to,tx.data,params[1])) as T;
    },
    evmSnapshot: opts.snapshot ?? (async () => {throw Error("unexpected EVM discovery");}),
  };
}
describe("Wallet Detox permission snapshots", () => {
  it("normalizes only supported chain-specific addresses", () => {
    expect(normalizeWatchTarget(" Base ", "0x"+"AB".repeat(20))).toEqual({network:"base",address:"0x"+"ab".repeat(20)});
    expect(() => normalizeWatchTarget("invalid",evmTarget.address)).toThrow();
    expect(() => normalizeWatchTarget("__proto__",evmTarget.address)).toThrow();
    expect(() => normalizeWatchTarget("solana",evmTarget.address)).toThrow();
    expect(() => normalizeWatchTarget("base",owner)).toThrow();
  });
  it("captures a regular SPL delegate across both token programs and ignores mint-level permanent delegates", async () => {
    const sol = vi.fn(async (method:string, params:unknown[]) => {
      expect(method).toBe("getTokenAccountsByOwner");
      const p = (params[1] as {programId:string}).programId;
      const nonDelegated = {owner:p,data:{parsed:{type:"account",info:{owner,mint,extensions:[{extension:"permanentDelegate"}]}}}};
      return {result:{value: p===program ? [{pubkey:account,account:tokenAccount()}] : [{pubkey:delegate,account:nonDelegated}]}};
    });
    const baseline = await snapshotPermissions(solTarget,services({sol}));
    expect(sol).toHaveBeenCalledTimes(2);
    expect(sol.mock.calls.map(c=>(c[1][1] as {programId:string}).programId)).toContain(TOKEN_2022_PROGRAM_ID.toBase58());
    expect(baseline).toEqual([{key:solPerm.key,label:expect.stringContaining("USDC")}]);
  });
  it("checks an exact saved delegate; removal, a changed delegate, closed accounts, and owner changes are no longer active", async () => {
    for (const [row, expected] of [[tokenAccount(),1], [null,0], [tokenAccount({delegate:undefined}),0],
      [tokenAccount({owner:delegate}),0], [tokenAccount({delegate:mint}),0], [tokenAccount({delegatedAmount:{amount:"0"}}),0]] as const) {
      const sol = vi.fn(async () => ({result:{value:[row]}}));
      expect(await recheckPermissions(solTarget,[solPerm],services({sol}))).toHaveLength(expected);
      expect(sol).toHaveBeenCalledWith("getMultipleAccounts",[[account],{encoding:"jsonParsed",commitment:"finalized"}]);
    }
  });
  it("refuses to classify missing or malformed RPC data as a revocation", async () => {
    for (const response of [{error:{code:-1}}, {result:{value:[]}}, {result:{value:[{}]}},
      {result:{value:[tokenAccount({delegatedAmount:{amount:"unknown"}})]}}]) {
      await expect(recheckPermissions(solTarget,[solPerm],services({sol:async () => response}))).rejects.toThrow();
    }
  });
  it("queries the original ERC-20 spender on the right chain and block independently of discovery", async () => {
    const call = vi.fn(async () => "0x"+word(1n));
    expect(await recheckPermissions(evmTarget,[perm("erc20")],services({call}))).toEqual([perm("erc20")]);
    expect(call).toHaveBeenCalledWith(token,"0xdd62ed3e"+evmTarget.address.slice(2).padStart(64,"0")+spender.slice(2).padStart(64,"0"),"0x81");
    expect(await recheckPermissions(evmTarget,[perm("erc20")],services({call:async () => "0x"+word(0n)}))).toEqual([]);
    await expect(recheckPermissions(evmTarget,[perm("erc20")],services({chainId:"0x1",call}))).rejects.toThrow();
    for (const bad of [null,"0x","0x00","0x"+word(1n)+word(1n)]) {
      await expect(recheckPermissions(evmTarget,[perm("erc20")],services({call:async () => bad}))).rejects.toThrow();
    }
  });
  it("confirms both Permit2 amount+expiry and the underlying ERC-20 allowance", async () => {
    const now = 1_800_000_000;
    for (const [amount,expiry,underlying,expected] of [[7n,now+20,1n,1],[7n,now-1,1n,0],[0n,now+20,1n,0],[1n,now+20,0n,0]] as const) {
      const call = async (to:string) => to===PERMIT2_SINGLETON ? "0x"+word(amount)+word(BigInt(expiry))+word(9n) : "0x"+word(underlying);
      expect(await recheckPermissions(evmTarget,[perm("permit2")],services({call}),now*1000)).toHaveLength(expected);
    }
    await expect(recheckPermissions(evmTarget,[perm("permit2")],services({call:async () => "0x"+word(1n)}))).rejects.toThrow();
  });
  it("counts only effectively unlimited EVM approvals when selected", async () => {
    const target = { ...evmTarget, reminder: { interval:1, unit:"weeks", scope:"unlimited" } } as const;
    const now = 1_800_000_000, maxAllowance = (1n << 256n) - 1n, maxPermit = (1n << 160n) - 1n;
    for (const [amount, underlying, expected] of [[maxPermit,maxAllowance,2],[maxPermit,1n,0],[10n,maxAllowance,1]] as const) {
      const call = async (to:string) => to===PERMIT2_SINGLETON
        ? "0x"+word(amount)+word(BigInt(now+20))+word(1n) : "0x"+word(underlying);
      expect(await recheckPermissions(target,[perm("erc20"),perm("permit2")],services({call}),now*1000)).toHaveLength(expected);
    }
  });
  it("rechecks positively discovered EVM candidates and rejects an upstream failure even if some findings were present", async () => {
    const payload = {active:0,blockNumber:129,nativeBalanceWei:0n,accountCode:"0x",scannedTokens:[],
      allowances:[{kind:"erc20" as const,tokenAddress:token,spenderAddress:spender,symbol:"USDC",allowanceRaw:"10"}]};
    const empty = services({snapshot:async () => ({...payload,discoveryReady:false})});
    await expect(snapshotPermissions(evmTarget,empty)).rejects.toThrow();
    const deps = services({snapshot:async () => ({...payload,discoveryReady:true}), call:async () => "0x"+word(7n)});
    expect(await snapshotPermissions(evmTarget,deps)).toEqual([{key:perm("erc20").key,label:expect.stringContaining("USDC")}]);
  });
});

// Known event signatures from the canonical Permit2 IAllowanceTransfer interface.
const permit2Topics = [
  "0xda9fa7c1b00402c17d0161b249b1ab8bbec047c5a52207b9c112deffd817036b", // Approval
  "0xc6a377bfc4eb120024a8ac08eef205be16b817020812c73223e81d1bdb9708ec", // Permit
];
function discoverPermit2(event: string, failure?: "index" | "reading" | "range") {
  const indexed = (address:string) => "0x" + address.slice(2).padStart(64,"0");
  const original = "0x927da105" + [evmTarget.address,token,spender].map(address=>indexed(address).slice(2)).join("");
  const fetchImpl: typeof fetch = async (_url, request) => {
    if (!request?.body) return Response.json({data:[]});
    const {method,params} = JSON.parse(String(request.body));
    let result: unknown = "0x";
    if (method === "eth_blockNumber") result = "0x40000";
    if (method === "eth_getBalance") result = "0x0";
    if (method === "eth_getLogs") {
      const filter = params[0];
      result = [];
      if (filter.address === PERMIT2_SINGLETON) {
        if (failure === "index" || (failure === "range" && filter.fromBlock === "0x0")) return Response.json({error:{code:-32603}});
        if (Array.isArray(filter.topics[0]) && filter.topics[0].includes(event) &&
            filter.topics[1] === indexed(evmTarget.address)) {
          result = [{address:PERMIT2_SINGLETON,topics:[event,indexed(evmTarget.address),indexed(token),indexed(spender)]}];
        }
      }
    }
    if (method === "eth_call") {
      const {data,to} = params[0];
      if (data.startsWith("0xdd62ed3e")) result = "0x"+word(0n);
      if (to===PERMIT2_SINGLETON && data.startsWith("0x927da105")) {
        if (data === original && failure === "reading") return Response.json({error:{code:-32603}});
        result = "0x" + word(data===original ? 14n : 0n) + word(2_000_000_000n) + word(1n);
      }
    }
    return Response.json({result});
  };
  return fetchLiveEvmSnapshot(evmTarget.address, "base", {verifiedRpcUrls:["https://rpc.invalid"],fetchImpl});
}
describe("live EVM discovery with a local RPC fixture", () => {
  it.each(permit2Topics)("discovers a non-listed token/spender from Permit2 event %s", async topic => {
    const snapshot = await discoverPermit2(topic);
    expect(snapshot.discoveryReady).toBe(true);
    expect(snapshot.allowances).toContainEqual(expect.objectContaining({kind:"permit2",tokenAddress:token,
      spenderAddress:spender,allowanceRaw:"14"}));
  });
  it("keeps fallback findings but does not treat shortened log coverage as sufficient for reminder enrollment", async () => {
    const snapshot = await discoverPermit2(permit2Topics[0], "range");
    expect(snapshot.allowances).toContainEqual(expect.objectContaining({kind:"permit2",allowanceRaw:"14"}));
    expect(snapshot.discoveryReady).toBe(false);
    const deps = services({snapshot:async () => snapshot});
    await expect(snapshotPermissions(evmTarget, deps)).rejects.toThrow();
  });
  it.each(["reading","index"] as const)("refuses an incomplete enrollment when an observed permission %s is unavailable", async failure => {
    expect((await discoverPermit2(permit2Topics[0], failure)).discoveryReady).toBe(false);
  });
});
