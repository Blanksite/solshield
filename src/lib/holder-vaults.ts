import { PublicKey, type Connection } from "@solana/web3.js";
import { getAssociatedTokenAddressSync, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import type { HolderAccount } from "./holder-concentration";
import { KNOWN_POOL_AND_LOCK_OWNERS } from "./holder-concentration";

export const PUMP_PROGRAM_ID = new PublicKey("6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P");
const stakeFast = new PublicKey("FBnvdpMLZFFPGuANzPHvgRoRdW6LpnkqTxB8o6ntBq2X");

// Byte offsets in Raydium's published pool layouts and the PumpSwap Pool IDL.
const layouts: Record<string, { mints: number[]; vaults: number[]; discriminator?: string; size?: number }> = {
  "675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8": { mints: [400, 432], vaults: [336, 368], size: 752 },
  "CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C": { mints: [168, 200], vaults: [72, 104], discriminator: "f7ede3f5d7c3de46" },
  "CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK": { mints: [73, 105], vaults: [137, 169], discriminator: "f7ede3f5d7c3de46" },
  "LanMV9sAd7wArD4vJFi2qDdfnVhFxYSUg6eADduJ3uj": { mints: [205, 237], vaults: [269, 301], discriminator: "f7ede3f5d7c3de46" },
  "pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA": { mints: [43, 75], vaults: [139, 171], discriminator: "f19a6d0411b16dbc" },
};

export function poolStateVault(program: string, data: Buffer, mint: PublicKey) {
  const layout = layouts[program];
  if (!layout || (layout.size && data.length !== layout.size) ||
      (layout.discriminator && data.subarray(0, 8).toString("hex") !== layout.discriminator)) return;
  const side = layout.mints.findIndex(offset => data.subarray(offset, offset + 32).equals(mint.toBuffer()));
  if (side < 0 || data.length < layout.vaults[side] + 32) return;
  return new PublicKey(data.subarray(layout.vaults[side], layout.vaults[side] + 32)).toBase58();
}

export function pumpCurveForMint(mint: PublicKey) {
  return PublicKey.findProgramAddressSync([Buffer.from("bonding-curve"), mint.toBuffer()], PUMP_PROGRAM_ID)[0];
}

export function pumpCurveTokenAccounts(mint: PublicKey) {
  const curve = pumpCurveForMint(mint);
  return [TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID].map(program =>
    getAssociatedTokenAddressSync(mint, curve, true, program).toBase58());
}

export async function readHolderVaults(connection: Connection, mint: PublicKey, tokenProgram: PublicKey,
  rows: readonly HolderAccount[], slot: number | null, markets: string[]) {
  const owners = new Set(rows.flatMap(row => row.owner ? [row.owner] : []));
  if ([...owners].some(owner => KNOWN_POOL_AND_LOCK_OWNERS.has(owner))) {
    try {
      const response = await fetch("https://api-v3.raydium.io/pools/info/mint?mint1=" + mint.toBase58() +
        "&poolType=all&poolSortField=liquidity&sortType=desc&pageSize=12&page=1", { signal: AbortSignal.timeout(2000) });
      const records = response.ok ? (await response.json()).data?.data : null;
      if (Array.isArray(records)) markets = [...new Set([...markets, ...records.slice(0,12).flatMap(p => typeof p?.id === "string" ? [p.id] : [])])];
    } catch { /* The index locates candidate states. State bytes establish the vault. */ }
  }
  const candidates = [...new Set([...markets.slice(0, 32), ...owners])].flatMap(owner => {
    try {
      const key = new PublicKey(owner);
      return markets.includes(owner) || !PublicKey.isOnCurve(key.toBytes()) ? [key] : [];
    } catch { return []; }
  });
  const staking = new Set<string>();
  const pools = new Set(pumpCurveTokenAccounts(mint));
  const labels = new Map([...pools].map(address => [address, "Pump.fun curve"]));
  if (!candidates.length) return { staking, pools, labels };
  const states = await Promise.race([
    connection.getMultipleAccountsInfo(candidates, { commitment: "confirmed", minContextSlot: slot ?? undefined }).catch(() => null),
    new Promise<null>(resolve => { const timer = setTimeout(() => resolve(null), 2200); timer.unref?.(); }),
  ]);
  const mintBytes = mint.toBuffer();
  for (const [i, state] of (states ?? []).entries()) {
    if (!state) continue;
    const pool = poolStateVault(state.owner.toBase58(), state.data, mint);
    if (pool) {
      pools.add(pool);
      labels.set(pool, state.owner.toBase58() === "pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA" ? "PumpSwap" : "Raydium");
    }
    // Stake Fast Vault v1: Anchor discriminator, creator pubkey, then mint pubkey.
    if (!state || !state.owner.equals(stakeFast) || state.data.length !== 130 ||
        state.data.subarray(0, 8).toString("hex") !== "d308e82b02987577" || !state.data.subarray(40, 72).equals(mintBytes)) continue;
    const ata = getAssociatedTokenAddressSync(mint, candidates[i], true, tokenProgram).toBase58();
    if (rows.some(row => row.address === ata && row.owner === candidates[i].toBase58())) staking.add(ata);
  }
  return { staking, pools, labels };
}
