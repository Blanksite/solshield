import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import { EVM_CHAINS } from "@/lib/evm-security";
import ThemeToggleButton from "@/components/ThemeToggleButton";
import Eip7702RelayAutopsyPanel from "./Eip7702RelayAutopsyPanel";
import IncidentForm from "./IncidentForm";
import s from "./wallet-incident.module.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Wallet Incident Check | SolShield",
  description: "Investigate a public X post, wallet address or transaction, inspect EIP-7702 delegations & Relay cross-chain bridges, and trace transfers across supported Solana and EVM networks.",
  alternates: { canonical: "/wallet-incident" },
};

export default async function WalletIncidentPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const resolved = searchParams ? await searchParams : undefined;
  const rawTx = resolved?.tx ?? resolved?.hash;
  const rawNetwork = resolved?.network ?? resolved?.chain;
  const initialTx = typeof rawTx === "string" ? rawTx.trim() : "";
  const initialNetwork = typeof rawNetwork === "string" ? rawNetwork.trim() : "";

  return (
    <main className={`solshield-subpage ${s.page}`} lang="en">
      <div className={s.shell}>
        <header className={s.nav}>
          <Link href="/" className={s.brand}><img src="/logo.png" width="32" height="32" alt="" />SolShield</Link>
          <div style={{ display: "inline-flex", alignItems: "center", gap: 12 }}>
            <Link href="/agents"><ArrowLeft size={16} aria-hidden="true" /> Security agents</Link>
            <ThemeToggleButton />
          </div>
        </header>
        <div className={s.hero}>
          <div>
            <span className={s.network}><span />Solana + EVM + TRON · EIP-7702 &amp; Relay</span>
            <h1>Wallet Incident<br className={s.lineBreak} /> Check</h1>
            <p>Start with an X post, wallet address or transaction. Detect EIP-7702 root-key executions vs old approvals, TRON TRC-20 &amp; multisig hijacks, trace Relay/CCTP/NEAR bridges, and export a compliance dossier.</p>
          </div>
        </div>
        <Eip7702RelayAutopsyPanel initialTx={initialTx} initialNetwork={initialNetwork} />
        <IncidentForm networks={Object.values(EVM_CHAINS).map(chain => ({ key: chain.key, label: chain.shortName, explorer: chain.explorerUrl }))} />
        <p className={s.footer}><ShieldCheck size={16} aria-hidden="true" /> Public on-chain data only. No wallet connection or signature required.</p>
      </div>
    </main>
  );
}

