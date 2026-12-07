import { ToolText } from "@/components/ToolText";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { EVM_CHAINS } from "@/lib/evm-security";
import ThemeToggleButton from "@/components/ThemeToggleButton";
import { LanguageSelect } from "@/components/SiteLanguage";
import AirdropForm from "./AirdropForm";
import s from "./airdrop.module.css";

export const metadata: Metadata = {
  title: "Airdrop Check | SolShield",
  description: "Inspect an airdrop link and preview its transaction before signing.",
  alternates: { canonical: "/airdrop" },
};

export default function AirdropPage() {
  return <main className={s.page}>
    <div className={s.wrap}>
      <header className={s.nav}>
        <Link href="/" className={s.brand}><img src="/logo.png" width="30" height="30" alt="" />SolShield</Link>
        <div style={{ display: "inline-flex", alignItems: "center", justifyContent: "flex-end", gap: 8, flexWrap: "wrap" }}>
          <Link href="/agents"><ArrowLeft size={15} /> <ToolText text={"Security agents"} /></Link>
          <LanguageSelect />
            <ThemeToggleButton />
        </div>
      </header>
      <div className={s.intro}>
        <h1><ToolText text={"Airdrop Check"} /></h1>
        <p><ToolText text={"Give Airdrop Review a claim link or unsigned transaction. See what assets could move and which permissions the claim requests."} /></p>
      </div>
      <AirdropForm networks={Object.values(EVM_CHAINS).map(chain => ({ key: chain.key, label: chain.shortName }))} />
    </div>
  </main>;
}

