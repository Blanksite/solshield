import type { Metadata } from "next";
import CommandStudio from "@/components/landing/CommandStudio";

export const metadata: Metadata = {
  title: "Token Audit | SolShield",
  description: "Inspect Solana mint and freeze authorities, Token-2022 controls, and holder concentration.",
  alternates: { canonical: "/token-audit" },
};

export default function TokenAuditPage() {
  return <CommandStudio tool="token" />;
}
