import { ToolText } from "@/components/ToolText";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import ThemeToggleButton from "@/components/ThemeToggleButton";
import { LanguageSelect } from "@/components/SiteLanguage";
import WatchDashboard from "./watch-dashboard";
import styles from "../privacy-check.module.css";
import theme from "./watch.module.css";

export const metadata: Metadata = {
  title: "Privacy Watch · SolShield", alternates: { canonical: "/privacy-check/watch" },
  description: "Monitor finalized Helius Privacy Rings activity and receive public amount alerts.",
};
export default function Page() {
  return <main className={`${styles.page} ${theme.page}`}><div className={styles.shell}>
    <nav className={styles.nav} aria-label="Page navigation">
      <div className={theme.brands}>
        <Link href="/" className={styles.brand}><img src="/logo.jpg" alt="" width="30" height="30" />SolShield</Link>
        <span className={theme.divider} aria-hidden="true" />
        <a className={theme.helius} href="https://www.helius.dev/privacy" target="_blank" rel="noreferrer" aria-label="Helius Privacy Rings">
          <img src="/privacy-watch/helius.svg" alt="Helius" width="95" height="20" />
        </a>
      </div>
      <div style={{ display: "inline-flex", alignItems: "center", justifyContent: "flex-end", gap: 8, flexWrap: "wrap" }}>
        <Link href="/privacy-check"><ArrowLeft size={16} /> <ToolText text={"Privacy Check"} /></Link>
        <LanguageSelect />
            <ThemeToggleButton />
      </div>
    </nav>
    <header className={theme.hero}>
      <div className={theme.art} aria-hidden="true">
        <img className={theme.statue} src="/shield-guardian.webp" alt="" width="1672" height="941" />
        <img className={theme.ring} src="/privacy-watch/ring.svg" alt="" width="920" height="730" />
      </div>
      <div className={theme.copy}><p className={theme.eyebrow}>Solana mainnet <span aria-hidden="true">/</span> Privacy Rings</p>
      <h1>Privacy Watch</h1><p><ToolText text={"Watch one public Solana address and see which finalized Rings payments reveal their amount."} /></p>
    </div></header>
    <WatchDashboard />
    <footer className={styles.footer}><Link href="/privacy-check"><ToolText text={"Inspect a single transaction"} /></Link><Link href="/agents"><ToolText text={"Explore security agents"} /></Link><span>Built in Venice · <a href="https://x.com/Veniceai">@Veniceai</a></span></footer>
  </div></main>;
}
