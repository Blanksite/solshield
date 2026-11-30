import type { HolderSnapshot } from "../holder-concentration";
import { EVM_CHAINS } from "../evm-security";

const FACTORY = "0x1f7d7550b1b028f7571e69a784071f0205fd2efa";
const WETH = "0x0bd7d308f8e1639fab988df18a8011f41eacad73";
// Uniswap's chain 4663 deployment. This address holds balances for multiple v4 pools.
const V4_MANAGER = "0x8366a39cc670b4001a1121b8f6a443a643e40951";
const ZERO = "0x0000000000000000000000000000000000000000";
const DEAD = "0x000000000000000000000000000000000000dead";
const word = (address: string) => address.slice(2).padStart(64, "0");
const addressWord = (value: string) => /^0x0{24}[a-f0-9]{40}$/i.test(value) ? "0x" + value.slice(-40).toLowerCase() : null;
const pct = (balance: bigint, supply: bigint) => Number((balance * 1000000n / supply + 50n) / 100n) / 100;

export async function robinhoodHolderSnapshot(token: string, fetchImpl = fetch): Promise<HolderSnapshot | undefined> {
  const mint = token.toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(mint) || mint === WETH) return;
  for (const endpoint of EVM_CHAINS.robinhood.rpcUrls) {
    try {
      async function rpc(method: string, params: unknown[]) {
        const response = await fetchImpl(endpoint, { method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(3500) });
        if (!response.ok) throw new Error("RPC unavailable");
        const body = await response.json();
        if (typeof body.result !== "string" || !/^0x[0-9a-f]+$/i.test(body.result)) throw new Error("Invalid RPC result");
        return body.result as string;
      }
      const [chainId, block] = await Promise.all([rpc("eth_chainId", []), rpc("eth_blockNumber", [])]);
      if (BigInt(chainId) !== 4663n) continue;
      const call = (to: string, data: string) => rpc("eth_call", [{ to, data }, block]);
      const balance = async (address: string) => BigInt(await call(mint, "0x70a08231" + word(address)));
      const [poolWord, supplyHex, managerBalance, managerCode, decimalsHex] = await Promise.all([
        call(FACTORY, "0x1698ee82" + word(mint) + word(WETH) + "2710".padStart(64, "0")),
        call(mint,"0x18160ddd"), balance(V4_MANAGER), rpc("eth_getCode", [V4_MANAGER, block]), call(mint,"0x313ce567")]);
      const supply = BigInt(supplyHex);
      const decimals = Number(BigInt(decimalsHex));
      if (supply <= 0n || decimals > 255) return;
      const reserves = new Map<string, bigint>();
      const pool = addressWord(poolWord);
      if (!pool) return;
      if (pool !== ZERO) {
        const [a,b,f,amount] = await Promise.all([call(pool,"0x0dfe1681"),call(pool,"0xd21220a7"),
          call(pool,"0xc45a0155"),balance(pool)]);
        const tokens = [addressWord(a),addressWord(b)];
        if (addressWord(f) !== FACTORY || !tokens.includes(mint) || !tokens.includes(WETH)) return;
        reserves.set(pool, amount);
      }
      if (managerCode.length > 4 && managerBalance > 0n) reserves.set(V4_MANAGER, managerBalance);
      const totalReserve = [...reserves.values()].reduce((sum,amount) => sum + amount, 0n);
      if (!reserves.size || totalReserve > supply) return;
      const poolPct = pct(totalReserve, supply);
      const snapshot: HolderSnapshot = { source: "rpc", block: Number(BigInt(block)), slot: null, sampledAccounts: 0,
        supplyAtObservation: { raw: supply.toString(), decimals },
        rawTop5Pct: 0, rawTop10Pct: 0, walletTop5Pct: null, walletTop10Pct: null, poolPct, burnPct: null,
        excluded: [...reserves].map(([address,amount]) => ({ address, owner: address, kind: "pool",
          protocol: address === V4_MANAGER ? "Uniswap v4 manager" : "Uniswap v3 pool", pctOfSupply: pct(amount,supply) })) };
      try {
        const response = await fetchImpl("https://robinhoodchain.blockscout.com/api/v2/tokens/" + mint + "/holders",
          { signal: AbortSignal.timeout(3500), headers: { accept: "application/json" } });
        if (!response.ok) return snapshot;
        const page = await response.json();
        if (!Array.isArray(page.items) || !page.items.length) return snapshot;
        const addresses: string[] = page.items.slice(0, 20).map((row: { address?: { hash?: string } }) => row.address?.hash?.toLowerCase());
        if (!addresses.every(item => /^0x[0-9a-f]{40}$/.test(item)) || new Set(addresses).size !== addresses.length) return snapshot;
        const rows = await Promise.all(addresses.map(async address => ({ address, value: reserves.get(address) ?? await balance(address) })));
        if (rows.reduce((n,row) => n + row.value, 0n) > supply) return snapshot;
        rows.sort((a,b) => a.value > b.value ? -1 : a.value < b.value ? 1 : 0);
        const holders = rows.filter(row => !reserves.has(row.address) && row.address !== ZERO && row.address !== DEAD && row.value > 0n);
        const sum = (list: typeof rows, n: number) => pct(list.slice(0,n).reduce((v,row) => v + row.value, 0n), supply);
        const complete = page.next_page_params === null && page.items.length === rows.length;
        snapshot.sampledAccounts = rows.length;
        snapshot.rawTop5Pct = sum(rows,5);
        snapshot.rawTop10Pct = sum(rows,10);
        snapshot.walletTop5Pct = holders.length >= 5 || complete ? sum(holders,5) : null;
        snapshot.walletTop10Pct = holders.length >= 10 || complete ? sum(holders,10) : null;
        snapshot.rankedHolders = holders.slice(0,10).map(row => ({ address: row.address,
          pctOfSupply: pct(row.value,supply), uiAmount: Number(row.value) / 10 ** decimals }));
        return snapshot;
      } catch { return snapshot; }
    } catch { /* Try the next mainnet provider. */ }
  }
}

