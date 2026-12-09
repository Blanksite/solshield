import type { Metadata } from "next";
import CommandStudio from "@/components/landing/CommandStudio";

export const metadata: Metadata = {
  title: "Tx Firewall | SolShield",
  description: "Decode and simulate Solana transactions before signing. Inspect Solana Actions and proposed swaps.",
  alternates: { canonical: "/tx-firewall" },
};

export default function TxFirewallPage() {
  return <CommandStudio tool="payload" />;
}
