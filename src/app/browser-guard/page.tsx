import type { Metadata } from "next";
import BrowserGuardPageContent from "@/components/landing/BrowserGuardPageContent";

export const metadata: Metadata = {
  title: "Browser Guard | SolShield",
  description: "Review Solana and EVM wallet requests in Chrome, install Browser Guard, or try the signing demo.",
  alternates: { canonical: "/browser-guard" },
};

export default function BrowserGuardPage() {
  return <BrowserGuardPageContent />;
}
