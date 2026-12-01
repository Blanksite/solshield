import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import ThemeToggleButton from "@/components/ThemeToggleButton";
import RecipientForm from "./RecipientForm";
import s from "./recipient-check.module.css";

export const metadata: Metadata = {
  title: "Recipient Check | SolShield",
  description: "Compare a Solana or EVM destination with a trusted address before sending. Both addresses stay in your browser.",
  alternates: { canonical: "/recipient-check" },
};

export default function RecipientCheckPage() {
  return (
    <main className={s.page} lang="en">
      <div className={s.shell}>
        <nav className={s.nav} aria-label="SolShield navigation">
          <Link className={s.brand} href="/" prefetch={false}><img src="/logo.png" width="30" height="30" alt="" />SolShield</Link>
          <div style={{ display: "inline-flex", alignItems: "center", gap: 12 }}>
            <Link href="/" prefetch={false}><ArrowLeft size={16} aria-hidden="true" /> Home</Link>
            <ThemeToggleButton />
          </div>
        </nav>
        <header className={s.hero}>
          <h1>Recipient Check</h1>
          <p>Before you send, compare the destination in your wallet with an address you confirmed with the recipient.</p>
        </header>
        <RecipientForm />
      </div>
    </main>
  );
}
