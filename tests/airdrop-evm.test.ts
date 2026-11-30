import { afterEach, describe, expect, it, vi } from "vitest";
import { EVM_CHAINS } from "../src/lib/evm-security";
import { inspectClaim } from "../src/lib/airdrop-dispatch";

const wallet = "0x0000000000000000000000000000000000000022", dest = "0x0000000000000000000000000000000000000033";
const word = (x: string) => "0x" + x.slice(2).padStart(64, "0");
const chainInput = (chainId: number) => ({kind:"transaction", input:JSON.stringify({from:wallet,to:dest,value:"1",chainId})});
afterEach(() => vi.unstubAllGlobals());
describe("Cross-chain airdrop checks", () => {
  it.each(Object.values(EVM_CHAINS))("routes $shortName by its actual RPC chain ID and never broadcasts", async chain => {
    const methods: string[] = [];
    vi.stubGlobal("fetch",vi.fn(async(url, init) => {
      expect(chain.rpcUrls).toContain(url);
      const {method,params} = JSON.parse(init.body);
      methods.push(method);
      if (method === "eth_chainId") return Response.json({ result:chain.chainIdHex });
      expect(method).toBe("eth_simulateV1");
      expect(params[0].blockStateCalls[0].calls[0]).toMatchObject({from:wallet,to:dest,value:"0x1"});
      return Response.json({result:[{calls:[{status:"0x1",gasUsed:"0x5208",logs:[{
        address:"0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee",
        topics:["0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef",word(wallet),word(dest)],data:word("0x1")
      }]}]}]});
    }));
    const out = await inspectClaim(chainInput(chain.chainId));
    expect(out.status).toBe("simulated");expect(out.network).toBe(chain.shortName);
    expect(out.evm?.events[0]).toContain("Outgoing 0.000000000000000001 " + chain.nativeSymbol);
    expect(methods).toEqual(["eth_chainId","eth_simulateV1"]);
  });
  it("decodes an ethereum: approval request and marks an eth_call-only result partial",async () => {
    vi.stubGlobal("fetch",vi.fn(async(_url, init) => {
      const {method,params} = JSON.parse(init.body);
      if (method === "eth_chainId") return Response.json({result:"0x2105"});
      if (method === "eth_call") { expect(params[0].data.slice(0,10)).toBe("0x095ea7b3"); return Response.json({result:"0x"}); }
      return Response.json({error:{code:-32601}});
    }));
    const result=await inspectClaim({kind:"link",input:"ethereum:"+dest+"@8453/approve?address="+wallet+"&uint256=1e18"});
    expect(result.status).toBe("partial"); expect(result.network).toBe("Base");
    expect(result.warnings.join(" ")).toMatch(/approve/i);expect(result.evm).toBeUndefined();
  });
  it("only reports the domain for an ordinary EVM page", async () => {
    const network = vi.fn();vi.stubGlobal("fetch", network);
    const out = await inspectClaim({kind:"link", network:"base",input:"https://example.org/claim",wallet});
    expect(out.status).toBe("link-only");expect(out.domain?.hostname).toBe("example.org");expect(network).not.toHaveBeenCalled();
  });
  it("keeps reverted or wrong-network simulations unverified", async () => {
    vi.stubGlobal("fetch",vi.fn(async(_url, init) => Response.json({result:JSON.parse(init.body).method==="eth_chainId"?"0x1":[{calls:[{status:"0x0",logs:[]}]}]})));
    expect((await inspectClaim(chainInput(1))).status).toBe("unverified");
    expect((await inspectClaim(chainInput(8453))).status).toBe("unverified");
  });
  it.each([
    {...chainInput(1), network:"base"}, chainInput(99999999),
    {kind:"link",input:"ethereum:"+wallet+"@1/mystery"},
    {kind:"transaction",input:JSON.stringify({to:dest})},
    {kind:"transaction",input:JSON.stringify({method:"eth_sendRawTransaction",params:["0x11"]})},
    {kind:"transaction",input:JSON.stringify({to:dest,from:wallet,chainId:1}),wallet:dest},
  ])("rejects ambiguous chain, unsupported or signed inputs before RPC",async input=>{
    const remote=vi.fn();vi.stubGlobal("fetch",remote);
    await expect(inspectClaim(input)).rejects.toThrow();expect(remote).not.toHaveBeenCalled();
  });
});

