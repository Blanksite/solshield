import type { Metadata } from "next";
import BrowserGuardPageContent from "@/components/landing/BrowserGuardPageContent";

export const metadata: Metadata = {
  title: "Browser Guard | SolShield",
  description: "Download Browser Guard for Chrome to review Solana and EVM wallet requests. Turn on Claim Only for a tab to block supported EVM spending requests.",
  alternates: { canonical: "/browser-guard" },
};

export default function BrowserGuardPage() {
  return <BrowserGuardPageContent />;
}
