import type { Metadata } from "next";
import { BuildCheckFeedClient } from "@/components/buildcheck/BuildCheckFeedClient";
import { queryArchivedFeed } from "@/lib/buildcheck/archive-store";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Public Audit Feed · SolShield® BuildCheck",
  description:
    "Browse permanently archived SolShield BuildCheck forensic reports across Solana, Robinhood Chain L2, EVM contracts, GitHub repositories, websites, and X claims.",
};

export default async function BuildCheckFeedPage() {
  const initial = await queryArchivedFeed({ sort: "latest", limit: 30, offset: 0 });
  return (
    <BuildCheckFeedClient
      initialItems={initial.items}
      initialTotal={initial.total}
      initialTally={initial.tally}
    />
  );
}
