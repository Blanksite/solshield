import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import ThemeToggleButton from "@/components/ThemeToggleButton";
import { ToolText } from "@/components/ToolText";
import { EIP7702_SCAN_CHAINS } from "@/lib/eip7702-inspector";
import { EVM_CHAINS } from "@/lib/evm-security";
import TerminalChat from "./TerminalChat";
import s from "./terminal.module.css";

export const metadata: Metadata = {
  title: "Wallet Terminal | SolShield",
  description: "Paste a wallet, token, link or transaction, or send a screenshot. Get a plain answer about what can go wrong, on Solana and EVM networks. No wallet connection.",
  alternates: { canonical: "/terminal" },
};

const networks = Object.values(EVM_CHAINS).map(({ key, shortName, canonicalTokens }) => ({
  key, tokens: canonicalTokens.map(token => token.address.toLowerCase()), name: EIP7702_SCAN_CHAINS.find(chain => chain.key === key)?.shortName ?? shortName,
}));

export default function TerminalPage() {
  return <main className={s.page}>
    <div className={s.shell}>
      <nav className={s.nav} aria-label="SolShield navigation">
        <Link className={s.brand} href="/" prefetch={false}><img src="/logo.png" width="30" height="30" alt="" />SolShield</Link>
        <div className={s.navEnd}>
          <Link href="/" prefetch={false}><ArrowLeft size={16} aria-hidden="true" /> <ToolText text="Home" /></Link>
          <ThemeToggleButton />
        </div>
      </nav>
      <header className={s.intro}>
        <h1><ToolText text="Paste a wallet. Ask anything." /></h1>
        <p><ToolText text="Wallets, tokens, links, transactions and screenshots, explained in plain words. No wallet connection needed." /></p>
      </header>
      <TerminalChat networks={networks} />
      <footer className={s.foot}>
        <p><ToolText text="We send the address to blockchain providers and GoPlus to look up permissions. The AI sees the results and your question, never the address. SolShield doesn’t store the chat." /></p>
        <p><ToolText text="When you paste a link, we check it with GoPlus, open the page for you, and the AI reads the start of it." /></p>
        <p><ToolText text="When you send a screenshot, the AI sees the whole picture. Cut out anything private first. We don’t store it." /></p>
        <p><ToolText text="Automated checks can miss risks. Always read what your wallet shows before you sign." /> <Link href="/privacy" prefetch={false}><ToolText text="Privacy Policy" /></Link></p>
        <p className={s.venice}><span className={s.veniceMark} aria-hidden="true" />Built in Venice</p>
      </footer>
    </div>
  </main>;
}
