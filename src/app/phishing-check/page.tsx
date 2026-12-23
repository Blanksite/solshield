import type { Metadata } from "next";
import { getPublicVeniceRouterSpec } from "@/lib/venice-router";
import PhishingCheckClient from "./PhishingCheckClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Venice Vision Phishing Scanner | SolShield®",
  description:
    "Upload or paste any suspicious wallet popup, fake airdrop page, or support DM screenshot for zero-retention Venice AI Vision phishing & Domain Guard inspection.",
  alternates: { canonical: "/phishing-check" },
};

export default function PhishingCheckPage() {
  const initialRouterSpec = getPublicVeniceRouterSpec();
  return <PhishingCheckClient initialRouterSpec={initialRouterSpec} />;
}
