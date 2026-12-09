import { finalizedMainnetRpc } from "../rings-receipt";
import { getVerifiedCanonicalAsset } from "../token-scanner";
import { inspectFarmReward, KAMINO_FARMS } from "./farm-reward-receipt";
import { stakingDepositAmount } from "./report-presentation";
import type { BuildCheckReport, ClaimVsProofRow } from "./types";

export async function collectStakingRewardClaim(
  report: BuildCheckReport,
  timeoutMs: number,
  rpc = finalizedMainnetRpc,
): Promise<ClaimVsProofRow | undefined> {
  const { target, chain, stakingUsage } = report;
  if (!chain || chain.chainFamily !== "solana") return;
  const mint = chain.mintAddress;
  const directFarm = chain.accountOwner === KAMINO_FARMS && target.kind === "token_ca" &&
    target.chainFamily === "solana" && target.mintAddress === mint && target.rawInput.trim() === mint;
  if (!directFarm && stakingUsage?.mint !== mint) return;

  const row: ClaimVsProofRow = {
    id: `staking:solana-mainnet:${mint}:farm-reward`,
    claim: "Staking reward paid to a wallet",
    status: "UNVERIFIED",
    evidence: "The reward check could not finish reading finalized Solana data.",
    source: { label: "Kamino Farms reward check", chain: "Solana mainnet" },
  };
  if (timeoutMs <= 0) return row;
  const deadline = AbortSignal.timeout(timeoutMs);
  try {
    const result = await inspectFarmReward(report, undefined, (method, params) => rpc(method, params, deadline));
    if (result.status === "unsupported") {
      row.evidence = "No supported reward farm could be linked to this address.";
    } else if (result.status === "unverified") {
      row.evidence = result.farm
        ? "No payout was verified in the recent finalized transactions checked for this farm."
        : "Several farms matched. The evidence does not identify a single farm payout.";
    } else {
      const { receipt } = result;
      const token = getVerifiedCanonicalAsset(receipt.mint)?.symbol ?? receipt.mint;
      const amount = stakingDepositAmount(receipt, "en-US", { tokens: token, base: "base units" });
      row.status = "VERIFIED";
      row.evidence = `Wallet ${receipt.wallet} received ${amount} from farm ${receipt.farm} in this transaction.`;
      row.source = { label: "Finalized Solana receipt", chain: "Solana mainnet", url: "https://solscan.io/tx/" + receipt.signature };
    }
  } catch {
    // Other claims can still be published if the optional reward lookup is unavailable.
  }
  return row;
}
