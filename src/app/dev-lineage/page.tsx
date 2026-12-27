import { Metadata } from "next";
import DevLineagePanel from "@/components/dev-lineage/DevLineagePanel";

export const metadata: Metadata = {
  title:
    "SolShield® Dev Lineage & Cabal Tree — Rugpuller Wallet Forensics",
  description:
    "Paste a Solana token. See which wallet made it and how many tokens that wallet has made before. Built in Venice.",
};

export default function DevLineagePage() {
  return <DevLineagePanel />;
}
