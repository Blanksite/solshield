import type { Metadata } from "next";
import Link from "next/link";
import ResearchGuide, { type GuideSection } from "@/components/ResearchGuide";

const description = "Use SolShield to check a project, preview an airdrop claim, trace a wallet transfer, or inspect a Privacy Rings payment.";
export const metadata: Metadata = {
  title: "SolShield Docs | A guide to the research tools",
  description,
  alternates: { canonical: "/docs" },
  openGraph: { title: "SolShield Docs", description, url: "/docs" },
  twitter: { card: "summary", title: "SolShield Docs", description },
};

const sections: GuideSection[] = [
  {
    id: "buildcheck", title: "Check a project",
    body: <>
      <p>Paste a token contract address, project website, GitHub repository, or public X post into BuildCheck. When starting with a link, check that the contract and network SolShield found match the project you meant to investigate.</p>
      <p>Open <strong>Claims vs Receipts</strong> and pick a claim that matters to you. For a staking product, open the linked transaction and match the program and slot. If the report found only trading activity, the staking claim is still open.</p>
      <p>On X, mention <strong>@SolShieldScan</strong> or <strong>@usesolshield</strong> with <strong>scan</strong> and the contract address. The link accompanying the card opens the full report.</p>
      <p><Link href="/buildcheck">Open BuildCheck →</Link></p>
    </>,
  },
  {
    id: "airdrop", title: "Review an airdrop before signing",
    body: <>
      <p>Paste the claim URL into <strong>Claim link</strong>. If the result says <strong>Domain check only</strong>, the site has been inspected and the transaction effects are still unknown. If you have the unsigned payload, select <strong>Transaction data</strong> and choose its network.</p>
      <p>Look for the asset, recipient, and any permission the transaction grants. A token approval can let a spender move funds later, even when the preview shows no immediate transfer. You can run the check without connecting a wallet.</p>
      <p><Link href="/airdrop">Open Airdrop Check →</Link></p>
    </>,
  },
  {
    id: "incident", title: "Trace a wallet transfer",
    body: <>
      <p>Start with a transaction hash or Solana signature if you have it. You can also enter a public wallet address or an X post about the incident. With a post, review the extracted addresses and select the relevant network before following the transfers.</p>
      <p>Use the flow chart to follow an asset from sender to recipient. Open the receipt and match the token contract and amount. Where <strong>Before and after</strong> is available, inspect the surrounding transactions for approvals, transfers, or other wallet activity.</p>
      <p><Link href="/wallet-incident">Open Wallet Incident Check →</Link></p>
    </>,
  },
  {
    id: "rings", title: "Inspect a Rings payment",
    body: <>
      <p>For a Helius Privacy Rings payment on Solana, preview what the planned operation reveals or paste a finalized signature to inspect the public receipt. Read the result for that operation. A public withdrawal can expose an amount even when another step used a private transfer.</p>
      <p><Link href="/privacy-check">Open Privacy Check →</Link> · <Link href="/privacy-check/watch">Watch a public wallet →</Link></p>
    </>,
  },
  {
    id: "agents", title: "Connect an AI agent",
    body: <>
      <p>Open the MCP page, choose your client, and copy its connection settings. Try a read-only check on a contract or domain and inspect the returned reasons before your agent makes a signing decision.</p>
      <p><Link href="/agent-firewall">Open MCP setup →</Link></p>
    </>,
  },
];

export default function DocsPage() {
  return <ResearchGuide current="Docs" title="Using SolShield" intro="Choose a tool for the project claim, unsigned transaction, or settled transfer you want to investigate." sections={sections} />;
}
