import type { Metadata } from "next";
import { fetchShieldSupplyTelemetry } from "@/lib/shield-tier";
import ShieldHubClient from "./ShieldHubClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "$SHIELD Solana Contract Address & Holder Utility | SolShield®",
  description:
    "Find the $SHIELD Solana mint and its Pump.fun and Solscan links. Check existing $SHIELD holder tiers by public wallet address.",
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
