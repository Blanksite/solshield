import type { Metadata } from "next";
import { fetchShieldSupplyTelemetry } from "@/lib/shield-tier";
import ShieldHubClient from "./ShieldHubClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "$SHIELD Holder Utility & Tier Verifier | SolShield®",
  description:
    "Verify your live on-chain $SHIELD balance (zero custody, read-only) to unlock expanded Watchdog wallet slots, EIP-7702 drift alerts, Forensic Dossier exports, and elevated @solshield/mcp API quotas.",
  alternates: { canonical: "/shield" },
};

export default async function ShieldPage() {
  const initialSupply = await fetchShieldSupplyTelemetry().catch(() => ({
    mint: "CMYb1BRKQyJBVRkrFdATB14PM62JbULzHsgbozGs2Sqx",
    decimals: 6,
    initialSupply: 1_000_000_000,
    currentSupply: null,
    burnedAmount: null,
    burnedPct: null,
    mintAuthorityRevoked: null,
    freezeAuthorityRevoked: null,
  }));

  return <ShieldHubClient initialSupply={initialSupply} />;
}
