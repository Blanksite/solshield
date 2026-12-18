import type { Metadata } from "next";
import { fetchShieldSupplyTelemetry } from "@/lib/shield-tier";
import ShieldHubClient from "./ShieldHubClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "$SHIELD Holder Utility & Tier Verifier | SolShield®",
  description:
    "Check existing $SHIELD holder tiers by public wallet address (zero custody, read-only).",
  alternates: { canonical: "/shield" },
};

export default async function ShieldPage() {
  const initialSupply = await fetchShieldSupplyTelemetry().then(({ mint: _mint, ...metrics }) => metrics).catch(() => ({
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
