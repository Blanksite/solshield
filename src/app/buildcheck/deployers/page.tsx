import type { Metadata } from "next";
import { BuildCheckDeployersClient } from "@/components/buildcheck/BuildCheckDeployersClient";
import { queryArchivedDeployers } from "@/lib/buildcheck/archive-store";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Deployer Leaderboard · SolShield® BuildCheck",
  description:
    "Track checked deployer wallets across SolShield BuildCheck audits and trace serial rugpuller funding trees with Dev Lineage.",
};

export default async function BuildCheckDeployersPage() {
  const initialItems = await queryArchivedDeployers({ sort: "checked", limit: 50 });
  return <BuildCheckDeployersClient initialItems={initialItems} />;
}
