import bs58 from "bs58";
import { mainnetSignature } from "../rings-receipt-input";
import { STAKE_FAST_PROGRAM, validStakingBlockTime, type ParsedStakingTransaction, type StakeFastVaultReference } from "./staking-usage";

export interface StakingPayout {
  wallet: string;
  tokenAccount: string;
  amountRaw: string;
  decimals: number;
}

export interface StakeFastWithdrawal {
  signature: string;
  slot: number;
  blockTime?: number;
  grossRaw: string;
  payout: StakingPayout;
  fee?: StakingPayout;
}

export interface StakeFastSnapshot {
  slot: number;
  pool: string;
  vault: string;
  deposits: "enabled" | "paused";
  balance?: { amountRaw: string; decimals: number; state: "initialized" | "frozen" };
  position?: {
    address: string;
    wallet: string;
    state: "staked" | "cooldown" | "withdrawable" | "empty" | "closed";
    amountRaw?: string;
    unlockAt?: number;
  };
}

// Anchor discriminators for this program's Withdraw instruction and Vault / Position accounts.
const WITHDRAW = "b712469c946da122";
const VAULT = "d308e82b02987577";
const POSITION = "aabc8fe47a40f7d0";
const U64_MAX = 18446744073709551615n;
const integerAmount = (value: unknown): value is string =>
  typeof value === "string" && /^\d{1,20}$/.test(value) && BigInt(value) <= U64_MAX;
const tokenPrecision = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 255;

export function stakingAddress(value: unknown): value is string {
  return typeof value === "string" && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value) && bs58.decode(value).length === 32;
}

export function stakeFastWithdrawal(tx: ParsedStakingTransaction, vault: StakeFastVaultReference): StakeFastWithdrawal | undefined {
  if (tx.meta?.err !== null || !Number.isSafeInteger(tx.slot) || tx.slot <= 0) return;
  const signature = tx.transaction?.signatures?.[0];
  const message = tx.transaction?.message;
  if (!signature || mainnetSignature(signature) !== signature || !Array.isArray(message?.accountKeys) || !Array.isArray(message.instructions)) return;

  const matching = message.instructions.flatMap((ix, index) => {
    if (ix.programId !== STAKE_FAST_PROGRAM || !Array.isArray(ix.accounts) || !ix.accounts.includes(vault.pool) ||
        !ix.accounts.includes(vault.mint) || !ix.accounts.includes(vault.account) || typeof ix.data !== "string" || ix.data.length > 64) return [];
    try {
      const data = Buffer.from(bs58.decode(ix.data));
      return data.subarray(0, 8).toString("hex") === WITHDRAW ? [{ ix, index }] : [];
    } catch { return []; }
  });
  if (matching.length !== 1) return;
  const [{ ix, index }] = matching;
  const sourceIxs = tx.meta.innerInstructions?.find(group => group.index === index)?.instructions;
  if (!Array.isArray(sourceIxs)) return;
  const transfers = sourceIxs.filter(child => child.parsed?.info?.source === vault.account);
  if (!transfers.length || transfers.length > 2) return;

  function tokenBalance(address: string, before: boolean) {
    const balances = before ? tx.meta.preTokenBalances : tx.meta.postTokenBalances;
    return balances?.find(balance => message.accountKeys[balance.accountIndex]?.pubkey === address);
  }

  const before = tokenBalance(vault.account, true);
  const after = tokenBalance(vault.account, false);
  const decimals = before?.uiTokenAmount?.decimals;
  if (!before || !after || !tokenPrecision(decimals) || after.uiTokenAmount?.decimals !== decimals ||
      before.mint !== vault.mint || after.mint !== vault.mint || before.owner !== vault.pool || after.owner !== vault.pool ||
      !integerAmount(before.uiTokenAmount.amount) || !integerAmount(after.uiTokenAmount.amount)) return;
  const gross = BigInt(before.uiTokenAmount.amount) - BigInt(after.uiTokenAmount.amount);
  const payouts: StakingPayout[] = [];
  for (const child of transfers) {
    const info = child.parsed?.info;
    const destination = info?.destination;
    const amount = info?.tokenAmount?.amount;
    if (child.stackHeight !== 2 || child.programId !== vault.tokenProgram || child.parsed?.type !== "transferChecked" ||
        info?.authority !== vault.pool || info.mint !== vault.mint || info.tokenAmount?.decimals !== decimals ||
        !stakingAddress(destination) || destination === vault.account || !ix.accounts?.includes(destination) ||
        !integerAmount(amount) || BigInt(amount) === 0n || payouts.some(payout => payout.tokenAccount === destination)) return;
    const from = tokenBalance(destination, true);
    const to = tokenBalance(destination, false);
    if (!to || to.mint !== vault.mint || !stakingAddress(to.owner) || to.uiTokenAmount?.decimals !== decimals ||
        !integerAmount(to.uiTokenAmount.amount) || (from && (from.mint !== vault.mint || from.owner !== to.owner ||
        from.uiTokenAmount?.decimals !== decimals || !integerAmount(from.uiTokenAmount.amount)))) return;
    if (BigInt(to.uiTokenAmount.amount) - BigInt(from?.uiTokenAmount.amount ?? "0") !== BigInt(amount)) return;
    payouts.push({ wallet: to.owner, tokenAccount: destination, amountRaw: amount, decimals });
  }

  if (payouts.reduce((total, payout) => total + BigInt(payout.amountRaw), 0n) !== gross) return;
  const owners = payouts.filter(payout => ix.accounts?.includes(payout.wallet) && message.accountKeys.some(key => key.pubkey === payout.wallet && key.signer));
  if (owners.length !== 1) return;
  const [payout] = owners;
  const fee = payouts.find(leg => leg !== payout);
  // The current Stake Fast fee is 50 bps, rounded down. An unrecognized split is not attributed.
  if (fee && BigInt(fee.amountRaw) !== gross / 200n) return;

  return { signature, slot: tx.slot, blockTime: validStakingBlockTime(tx.blockTime) ? tx.blockTime : undefined,
    grossRaw: gross.toString(), payout, ...(fee && { fee }) };
}

interface RpcAccount {
  owner?: string;
  data?: unknown;
}

function accountBytes(account: RpcAccount | null, discriminator: string, size: number): Buffer | undefined {
  const data = account?.data;
  if (account?.owner !== STAKE_FAST_PROGRAM || !Array.isArray(data) || typeof data[0] !== "string" || data[1] !== "base64") return;
  const bytes = Buffer.from(data[0], "base64");
  if (bytes.length === size && bytes.subarray(0, 8).toString("hex") === discriminator) return bytes;
}

function addressAt(data: Buffer, offset: number) {
  return bs58.encode(data.subarray(offset, offset + 32));
}

function vaultBalance(account: RpcAccount | null, vault: StakeFastVaultReference): StakeFastSnapshot["balance"] {
  if (account?.owner !== vault.tokenProgram) return;
  const data = account.data as { parsed?: { type?: unknown; info?: { mint?: unknown; owner?: unknown; state?: unknown; tokenAmount?: { amount?: unknown; decimals?: unknown } } } } | undefined;
  const info = data?.parsed?.info;
  if (data?.parsed?.type !== "account" || info?.mint !== vault.mint || info.owner !== vault.pool ||
      (info.state !== "initialized" && info.state !== "frozen") ||
      !integerAmount(info.tokenAmount?.amount) || !tokenPrecision(info.tokenAmount?.decimals)) return;
  return { amountRaw: info.tokenAmount.amount, decimals: info.tokenAmount.decimals, state: info.state };
}

export function stakeFastSnapshot(value: unknown, vault: StakeFastVaultReference, now: number): StakeFastSnapshot | undefined {
  const rpc = value as { context?: { slot?: number }; value?: Array<RpcAccount | null> } | null;
  const slot = rpc?.context?.slot;
  if (typeof slot !== "number" || !Number.isSafeInteger(slot) || slot <= 0 || !Array.isArray(rpc?.value) || rpc.value.length !== 3) return;
  const [pool, tokens, position] = rpc.value;
  const data = accountBytes(pool, VAULT, 130);
  // Vault stores the stake mint and SPL program after the admin public key. The final two bytes are pause and bump.
  if (!data || addressAt(data, 40) !== vault.mint || addressAt(data, 72) !== vault.tokenProgram || (data[128] !== 0 && data[128] !== 1)) return;
  const snapshot: StakeFastSnapshot = { slot, pool: vault.pool, vault: vault.account,
    deposits: data[128] === 1 ? "paused" : "enabled", balance: vaultBalance(tokens, vault) };

  const accounts = { address: vault.position, wallet: vault.wallet };
  if (position === null) return { ...snapshot, position: { ...accounts, state: "closed" } };
  const stake = accountBytes(position, POSITION, 88);
  if (!stake || addressAt(stake, 8) !== vault.pool || addressAt(stake, 40) !== vault.wallet) return snapshot;
  const amount = stake.readBigUInt64LE(72);
  const when = Number(stake.readBigInt64LE(80));
  if (when !== 0 && !validStakingBlockTime(when)) return snapshot;
  const state = amount === 0n ? "empty" : when === 0 ? "staked" : when <= now ? "withdrawable" : "cooldown";
  return { ...snapshot, position: { ...accounts, state, amountRaw: amount.toString(), unlockAt: when || undefined } };
}
