import type { Metadata } from "next";
import Link from "next/link";
import ResearchGuide, { type GuideSection } from "@/components/ResearchGuide";

const description = "How SolShield calculates BuildCheck scores, ranks token holders, and distinguishes a transaction preview from a settled receipt.";
export const metadata: Metadata = {
  title: "SolShield Methodology | Reading the evidence",
  description,
  alternates: { canonical: "/methodology" },
  openGraph: { title: "SolShield Methodology", description, url: "/methodology" },
  twitter: { card: "summary", title: "SolShield Methodology", description },
};

const sections: GuideSection[] = [
  {
    id: "scores", title: "Build integrity and token risk",
    body: <>
      <p><strong>Build integrity</strong> asks how well the available evidence supports the project’s claims. BuildCheck starts with the average of the available code, chain, domain, and holder scores, then applies penalties and evidence limits. Missing build proof or a material contradiction caps the score at 69/100. A critical token or identity risk caps it at 41/100.</p>
      <p><strong>Token risk</strong> describes what the contract checks detected on the selected network. For example, revoked mint and freeze authorities answer two specific questions about a Solana token. They leave separate questions about the project’s software and the distribution of its supply.</p>
      <aside><p><strong>Reading a 69/100.</strong> A token can have revoked authorities and a functioning website while its advertised staking service remains unverified. Open the staking claim and look for a receipt. The score does not estimate the probability of a loss.</p></aside>
    </>,
  },
  {
    id: "coverage", title: "Evidence coverage",
    body: <>
      <p>Coverage counts how many of four sources the scan observed. These are public code, on-chain deployment data, browser runtime, and holder analysis. <strong>2/4</strong> means two sources were observed. Open the report to see which two.</p>
      <p><strong>HTML only</strong> means the scanner fetched page content without observing the application run. <strong>Blocked</strong> means an access check prevented inspection. Even when Chromium opens a site, a successful response from a project API supports only the behavior observed in that session.</p>
      <p>BuildCheck can use Venice AI to help present collected evidence. The source attached to a claim lets you check what the summary says against the original observation.</p>
    </>,
  },
  {
    id: "holders", title: "Top wallets and excluded vaults",
    body: <>
      <p>On Solana, <strong>raw top five</strong> ranks token accounts in the sample by balance. For <strong>top-five wallets</strong>, SolShield groups accounts by resolved owner and excludes recognized liquidity pools, staking vaults, and burn balances. Each percentage uses total token supply as its denominator.</p>
      <aside><p><strong>Example.</strong> If five sampled wallet owners hold 12 million tokens out of a 100 million supply, their share is 12%. A recognized liquidity vault holding another 30 million appears separately. Removing it from the ranking leaves the denominator at 100 million.</p></aside>
      <p>For comparisons over time, match the contract, network, source, and sample size. Check that the second scan observed a later block or slot. Incomplete owner data can leave the filtered result unavailable. Two wallets can appear in the same ranking without sharing an owner.</p>
    </>,
  },
  {
    id: "receipts", title: "Matching a claim to a receipt",
    body: <>
      <p>Open the linked explorer on the network named in the report. Match the transaction identifier, execution status, program or contract, and operation. For a Solana staking claim, use the finalized signature and slot to locate the instruction. A swap involving the same token proves only that the swap took place.</p>
      <p><strong>Verified</strong> applies to the specific claim supported by the cited evidence. <strong>Contradicted</strong> means the scan found conflicting evidence. <strong>Unverified</strong> means the collected evidence did not settle the question. A later scan may have different evidence as code, websites, and chain state change.</p>
    </>,
  },
  {
    id: "transfers", title: "Previews and settled transfers",
    body: <>
      <p>Before signing, an unsigned payload can reveal instructions, recipients, or spending permissions. A simulation uses the chain state available when it runs. Balances, prices, and contract state can change before the transaction settles. A claim URL alone may provide only domain evidence.</p>
      <p>After settlement, transaction receipts and transfer events can show which asset moved between two addresses. The surrounding history is a sample. An earlier approval can be a lead, but timing alone cannot establish what the wallet owner clicked, who controlled an address, or how a key was accessed.</p>
      <p><Link href="/docs#incident">Follow a transfer in Wallet Incident Check →</Link></p>
    </>,
  },
];

export default function MethodologyPage() {
  return <ResearchGuide current="Methodology" title="Reading the evidence" intro="Follow a finding from its score to the source, and see which questions the available data can answer." sections={sections} />;
}
