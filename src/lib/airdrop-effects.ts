import type { JsonParsedAccountSnapshot } from "./tx-simulator";

export interface ClaimEffect {
  kind: "balance" | "delegate" | "owner" | "account-funding";
  amount?: string;
  rawAmount?: string;
  asset?: string;
  account: string;
  target?: string;
}

export interface ClaimEffects {
  wallet: string;
  feeLamports: number | null;
  feePaidByWallet: boolean;
  partial: boolean;
  effects: ClaimEffect[];
}

export function displayUnits(raw: bigint, decimals: number): string {
  const absolute = (raw < 0n ? -raw : raw).toString().padStart(decimals + 1, "0");
  const fraction = decimals ? absolute.slice(-decimals).replace(/0+$/, "") : "";
  return (raw < 0n ? "-" : "") + (decimals ? absolute.slice(0, -decimals) : absolute) + (fraction ? "." + fraction : "");
}

function tokenInfo(snapshot: JsonParsedAccountSnapshot | null) {
  if (!snapshot || !["TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"].includes(snapshot.owner)) return;
  if (!snapshot.data || Array.isArray(snapshot.data)) return;
  return snapshot.data.parsed?.info;
}

export function readClaimEffects(
  wallet: string, feePayer: string | null, addresses: string[],
  pre: (JsonParsedAccountSnapshot | null)[], post: (JsonParsedAccountSnapshot | null)[],
  fee: number | undefined, limited: boolean
): ClaimEffects {
  const effects: ClaimEffect[] = [];
  let partial = limited || addresses.length === 0 || pre.length !== addresses.length || post.length !== addresses.length;
  let walletObserved = false;
  for (const [i, address] of addresses.entries()) {
    if (pre[i] === undefined || post[i] === undefined) continue;
    const before = pre[i], after = post[i];
    const oldToken = tokenInfo(before), newToken = tokenInfo(after);
    if (address === wallet) {
      walletObserved = true;
      const start = before?.lamports ?? 0, end = after?.lamports ?? 0;
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)) partial = true;
      else if (end !== start) effects.push({ kind: "balance", asset: "SOL", account: wallet, amount: displayUnits(BigInt(end) - BigInt(start), 9), rawAmount: (BigInt(end) - BigInt(start)).toString() });
    }
    if (oldToken?.owner !== wallet && newToken?.owner !== wallet) continue;
    walletObserved = true;
    const token = newToken ?? oldToken;
    const decimals = token?.tokenAmount?.decimals;
    if (!token?.mint || decimals === undefined || !Number.isInteger(decimals) || decimals < 0 || decimals > 255) { partial = true; continue; }
    const start = oldToken?.owner === wallet ? oldToken.tokenAmount?.amount : "0";
    const end = newToken?.owner === wallet ? newToken.tokenAmount?.amount : "0";
    if (start === undefined || end === undefined || !/^\d+$/.test(start) || !/^\d+$/.test(end)) partial = true;
    else if (BigInt(end) !== BigInt(start)) effects.push({ kind: "balance", asset: token.mint, account: address, amount: displayUnits(BigInt(end) - BigInt(start), decimals) });
    if (!before && after && newToken?.owner === wallet && Number.isSafeInteger(after.lamports) && after.lamports > 0) {
      effects.push({ kind: "account-funding", asset: "SOL", account: address, amount: displayUnits(BigInt(after.lamports), 9) });
    }
    if (oldToken?.owner === wallet && newToken?.owner && newToken.owner !== wallet) {
      effects.push({ kind: "owner", account: address, target: newToken.owner });
    }
    if (newToken?.owner === wallet && newToken.delegate &&
      (newToken.delegate !== oldToken?.delegate || newToken.delegatedAmount?.amount !== oldToken?.delegatedAmount?.amount)) {
      const allowance = newToken.delegatedAmount?.amount;
      effects.push({ kind: "delegate", account: address, target: newToken.delegate, asset: token.mint,
        amount: allowance && /^\d+$/.test(allowance) ? displayUnits(BigInt(allowance), decimals) : undefined });
    }
  }
  return { wallet, effects, partial: partial || !walletObserved,
    feeLamports: typeof fee === "number" && Number.isSafeInteger(fee) && fee >= 0 ? fee : null, feePaidByWallet: feePayer === wallet };
}

