import type { Metadata } from "next";
import CommandStudio from "@/components/landing/CommandStudio";

export const metadata: Metadata = {
  title: "Vault & Blinks Studio | SolShield",
  description: "Try Solana wallet spending policies on devnet and inspect shareable Solana Actions.",
  alternates: { canonical: "/vault" },
};

export default function VaultAndBlinksPage() {
  return <CommandStudio tool="vault" />;
}
