import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { EVM_CHAINS } from "@/lib/evm-security";
import ThemeToggleButton from "@/components/ThemeToggleButton";
import AirdropForm from "./AirdropForm";
import s from "./airdrop.module.css";

export const metadata: Metadata = {
  title: "Airdrop Check | SolShield",
  description: "Inspect an airdrop link and preview its transaction before signing.",
  alternates: { canonical: "/airdrop" },
};

export default function AirdropPage() {
  return <main lang="en" className={s.page}>
    <div className={s.wrap}>
      <header className={s.nav}>
        <Link href="/" className={s.brand}><img src="/logo.png" width="30" height="30" alt="" />SolShield</Link>
        <div style={{ display: "inline-flex", alignItems: "center", gap: 12 }}>
          <Link href="/agents"><ArrowLeft size={15} /> Security agents</Link>
          <ThemeToggleButton />
        </div>
      </header>
      <div className={s.intro}>
        <h1>Airdrop Check</h1>
        <p>Give Airdrop Review a claim link or unsigned transaction. See what assets could move and which permissions the claim requests.</p>
      </div>
      <AirdropForm networks={Object.values(EVM_CHAINS).map(chain => ({ key: chain.key, label: chain.shortName }))} />
    </div>
  </main>;
}

