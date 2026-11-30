import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import { EVM_CHAINS } from "@/lib/evm-security";
import IncidentForm from "./IncidentForm";
import s from "./wallet-incident.module.css";

export const metadata: Metadata = {
  title: "Wallet Incident Check | SolShield",
  description: "Investigate a public X post, wallet address or transaction and trace transfers across supported Solana and EVM networks.",
  alternates: { canonical: "/wallet-incident" },
};

export default function WalletIncidentPage() {
  return (
    <main className={s.page} lang="en">
      <div className={s.shell}>
        <header className={s.nav}>
          <Link href="/" className={s.brand}><img src="/logo.png" width="32" height="32" alt="" />SolShield</Link>
          <Link href="/agents"><ArrowLeft size={16} aria-hidden="true" /> Security agents</Link>
        </header>
        <div className={s.hero}>
          <div>
            <span className={s.network}><span />Solana + EVM</span>
            <h1>Wallet Incident<br className={s.lineBreak} /> Check</h1>
            <p>Start with an X post, wallet address or transaction. Follow the money and inspect the receipts behind each transfer.</p>
          </div>
        </div>
        <IncidentForm networks={Object.values(EVM_CHAINS).map(chain => ({ key: chain.key, label: chain.shortName, explorer: chain.explorerUrl }))} />
        <p className={s.footer}><ShieldCheck size={16} aria-hidden="true" /> Public on-chain data only. No wallet connection or signature required.</p>
      </div>
    </main>
  );
}

