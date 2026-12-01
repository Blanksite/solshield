import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import ThemeToggleButton from "@/components/ThemeToggleButton";
import Inspector from "./inspector";
import styles from "./privacy-check.module.css";

export const metadata: Metadata = {
  title: "Privacy Check · SolShield",
  alternates: { canonical: "/privacy-check" },
  description: "Check what a Helius Privacy Rings payment exposes before signing or look up a finalized Solana mainnet receipt.",
};

export default function PrivacyCheckPage() {
  return (
    <main className={styles.page}>
      <div className={styles.shell}>
        <nav className={styles.nav} aria-label="Page navigation">
          <Link href="/" className={styles.brand}><img src="/logo.jpg" alt="" width="30" height="30" />SolShield</Link>
          <div style={{ display: "inline-flex", alignItems: "center", gap: 12 }}>
            <Link href="/#security-workspace"><ArrowLeft size={16} /> Tx Firewall</Link>
            <ThemeToggleButton />
          </div>
        </nav>
        <header className={styles.hero}>
          <div>
            <p className={styles.eyebrow}>Helius Privacy Rings</p>
            <h1>Privacy Check</h1>
            <p>Preview what a payment reveals before you sign, or look up a finalized Solana transaction to see its public receipt.</p>
            <Link href="/privacy-check/watch" className={styles.watchLink}>Monitor a wallet with Privacy Watch →</Link>
          </div>
        </header>
        <Inspector />
        <footer className={styles.footer}>
          <a href="https://github.com/helius-labs/privacy-rings/blob/shielded-pool-v1.0.0/docs/spec.md#default-ring" target="_blank" rel="noreferrer">Default Ring specification ↗</a>
          <span>Built in Venice · <a href="https://x.com/Veniceai" target="_blank" rel="noreferrer">@Veniceai</a></span>
        </footer>
      </div>
    </main>
  );
}
