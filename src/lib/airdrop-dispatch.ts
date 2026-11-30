import { findEvmChainKey, isValidEvmAddress, EVM_CHAINS } from "./evm-security";
import { checkEvmAirdrop } from "./airdrop-evm";
import { checkAirdrop, parseClaimInput, type AirdropResult } from "./airdrop-check";
import { publicClaimUrl } from "./airdrop-action";
import { evaluateDomainSafety } from "./domain-guard";

export async function inspectClaim(body: Record<string,unknown>): Promise<AirdropResult> {
  const selected = body.network ?? "auto";
  if (typeof selected !== "string") throw new Error("Invalid network.");
  const evm = findEvmChainKey(selected);
  if (!evm && !["auto", "solana"].includes(selected)) throw new Error("Unsupported network.");
  if (body.kind !== "link" && body.kind !== "transaction") throw new Error("Choose a claim link or transaction.");
  if (typeof body.input !== "string" || !body.input.trim() || body.input.length > (body.kind === "link" ? 2048 : 24576)) throw new Error("Enter a claim link or unsigned transaction within the input limit.");
  const value = body.input.trim();
  if (body.wallet !== undefined && typeof body.wallet !== "string") throw new Error("Invalid public wallet address.");
  const wallet = typeof body.wallet === "string" ? body.wallet.trim() : undefined;
  const payment = /^ethereum:/i.test(value);
  const object = value.startsWith("{") && body.kind === "transaction";
  if (payment || object) {
    if (selected === "solana") throw new Error("This is an EVM request. Select its EVM network or use Auto-detect.");
    return checkEvmAirdrop(value, evm, wallet);
  }
  if (evm || (selected === "auto" && wallet && isValidEvmAddress(wallet))) {
    if (body.kind !== "link" || /^(?:solana-action:)|^https:\/\/dial\.to\//i.test(value)) throw new Error("Paste an EVM claim link or unsigned EVM transaction JSON for this network.");
    if (wallet && !isValidEvmAddress(wallet)) throw new Error("Enter a valid public EVM address.");
    const parsed = publicClaimUrl(value);
    const {hostname,status,closestVerifiedBrand} = evaluateDomainSafety(parsed.hostname);
    return {status:"link-only", network: evm ? EVM_CHAINS[evm].shortName : undefined, domain:{hostname,status,closestVerifiedBrand},warnings:[],
      note:"Only the hostname was inspected. Paste an ethereum: transaction link or the unsigned EVM transaction to preview contract effects."};
  }
  const result = await checkAirdrop(parseClaimInput({...body,wallet}));
  return { ...result, network: result.status !== "link-only" || selected === "solana" ? "Solana" : undefined };
}

