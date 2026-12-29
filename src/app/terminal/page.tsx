import type { Metadata } from "next";
import localFont from "next/font/local";
import Link from "next/link";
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

// Geist Pixel is built from the same square dots as the SolShield logo.
const pixel = localFont({ src: "./fonts/GeistPixel-Square.woff2", variable: "--pixel", display: "swap" });
const sans = localFont({ src: "./fonts/Geist-Variable.woff2", variable: "--sans", weight: "100 900", display: "swap" });
const mono = localFont({ src: "./fonts/GeistMono-Variable.woff2", variable: "--mono", weight: "100 900", display: "swap", preload: false });

const networks = Object.values(EVM_CHAINS).map(({ key, shortName, canonicalTokens }) => ({
  key, tokens: canonicalTokens.map(token => token.address.toLowerCase()), name: EIP7702_SCAN_CHAINS.find(chain => chain.key === key)?.shortName ?? shortName,
}));

export default function TerminalPage() {
  return <main className={`${s.page} ${pixel.variable} ${sans.variable} ${mono.variable}`}>
    <TerminalChat networks={networks}
      top={<nav className={s.top} aria-label="SolShield navigation">
        <Link className={s.brand} href="/" prefetch={false}><img src="/logo.png" width="34" height="34" alt="" />SolShield</Link>
        <span className={s.early}><ToolText text="Early version" /></span>
        <span className={s.built}><span className={s.veniceMark} aria-hidden="true" />Built in Venice</span>
        <ThemeToggleButton />
      </nav>}
      intro={<>
        <h1><ToolText text="Paste a wallet. Ask anything." /></h1>
        <p><ToolText text="Wallets, tokens, links, transactions and screenshots, explained in plain words. No wallet connection needed." /></p>
      </>} />
    <footer className={s.foot}>
      <p className={s.venice}><span className={s.veniceMark} aria-hidden="true" />Built in Venice</p>
      <div>
        <p><ToolText text="We send the address to blockchain providers and GoPlus to look up permissions. The AI sees the results and your question, never the address. SolShield doesn’t store the chat." /></p>
        <p><ToolText text="When you paste a link, we check it with GoPlus, open the page for you, and the AI reads the start of it." /></p>
        <p><ToolText text="When you send a screenshot, the AI sees the whole picture. Cut out anything private first. We don’t store it." /></p>
        <p><ToolText text="When you follow money, we ask public indexes about every wallet it passed. Names of exchanges come from public lists." /></p>
        <p><ToolText text="Automated checks can miss risks. Always read what your wallet shows before you sign." /></p>
        <p><Link href="/" prefetch={false}><ToolText text="Home" /></Link><Link href="/privacy" prefetch={false}><ToolText text="Privacy Policy" /></Link></p>
      </div>
    </footer>
  </main>;
}
