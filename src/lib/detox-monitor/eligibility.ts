import { TOKEN_2022_PROGRAM_ID } from "@solana/spl-token";
import { finalizedMainnetRpc } from "../rings-receipt";
import { SHIELD_LAUNCH_MINT } from "../token-config";

// The relaunched Token-2022 mint has six decimal places.
const REQUIRED_RAW = 1_000_000n * 1_000_000n;

export class MonitorAccessError extends Error {
  constructor(readonly code: "holder_required" | "balance_unavailable") {
    super(code === "holder_required" ? "Wallet Detox Monitor requires 1,000,000 $SHIELD."
      : "Could not verify your $SHIELD balance. Please retry.");
  }
}

export async function requireMonitorHolder(owner: string): Promise<void> {
  let raw = 0n;
  try {
    // Include every token account owned by the signed-in wallet, including non-ATAs.
    const response = await finalizedMainnetRpc("getTokenAccountsByOwner", [
      owner, { mint: SHIELD_LAUNCH_MINT }, { encoding: "jsonParsed", commitment: "finalized" },
    ]);
    if (response.error || !Array.isArray(response.result?.value)) throw new Error("Invalid balance response");
    for (const { account } of response.result.value) {
      const info = account?.data?.parsed?.info;
      if (account?.owner !== TOKEN_2022_PROGRAM_ID.toBase58() || info?.owner !== owner || info?.mint !== SHIELD_LAUNCH_MINT ||
          info.tokenAmount?.decimals !== 6 || typeof info.tokenAmount.amount !== "string" || !/^\d+$/.test(info.tokenAmount.amount)) {
        throw new Error("Unexpected token account");
      }
      raw += BigInt(info.tokenAmount.amount);
    }
  } catch {
    throw new MonitorAccessError("balance_unavailable");
  }
  if (raw < REQUIRED_RAW) throw new MonitorAccessError("holder_required");
}
