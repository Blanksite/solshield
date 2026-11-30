import type { Metadata } from "next";
import { BuildCheckPulseClient } from "@/components/buildcheck/BuildCheckPulseClient";
import { fetchPulseRadarSnapshot } from "@/lib/buildcheck/pulse-radar";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Pulse Launch Radar · SolShield® BuildCheck",
  description:
    "Live launchpad, final-stretch, and migrated pool radar across Solana, Robinhood Chain L2, and major EVM chains with 1-click BuildCheck forensic verification.",
};

export default async function BuildCheckPulsePage() {
  const initialSnapshot = await fetchPulseRadarSnapshot("solana");
  return <BuildCheckPulseClient initialSnapshot={initialSnapshot} />;
}
