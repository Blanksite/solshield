import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, ArrowUpRight, Fingerprint, Radio, ScanLine } from "lucide-react";
import ThemeToggleButton from "@/components/ThemeToggleButton";
import s from "./agents.module.css";

export const metadata: Metadata = {
  title: "Security Agents | SolShield",
  description: "Review unsigned claims, investigate wallet transactions and monitor Helius Privacy Rings activity.",
  alternates: { canonical: "/agents" },
};
const agents = [
  { title: "Airdrop Review", icon: ScanLine, network: "Solana + EVM", description: "Before you sign, inspect the claim for outgoing assets, token allowances and changes of authority.", action: "Check a claim", href: "/airdrop" },
  { title: "Wallet Incident Analyst", icon: Fingerprint, network: "Solana + EVM", description: "Start with a public X post, wallet or transaction. Trace the transfers and inspect the receipts behind each finding.", action: "Investigate an incident", href: "/wallet-incident" },
  { title: "Privacy Watch", icon: Radio, network: "Helius Privacy Rings",
    description: "Follow finalized Privacy Rings activity for a public Solana address and see which payments reveal their amount.",
    action: "Watch an address", href: "/privacy-check/watch" },
];
export default function AgentsPage() {
  return <main className={s.page} lang="en"><div className={s.shell}>
    <nav className={s.nav}><Link href="/"><img src="/logo.jpg" alt="" width="30" height="30"/> SolShield</Link><div style={{ display: "inline-flex", alignItems: "center", gap: 12 }}><Link href="/"><ArrowLeft size={15}/> Home</Link><ThemeToggleButton /></div></nav>
    <header className={s.hero}><div><h1>Security agents</h1><p>Check a claim before signing and trace a transaction after it settles.</p></div></header>
    <div className={s.grid}>{agents.map(({ title, icon: Icon, network, description, action, href }) => <article key={href} className={s.card}>
      <div className={s.meta}><Icon size={24} aria-hidden="true"/><span>{network}</span></div><h2>{title}</h2><p>{description}</p>
      <Link href={href}>{action} <ArrowUpRight size={17} aria-hidden="true"/></Link>
    </article>)}</div>
    <footer className={s.footer}>Built in Venice · <a href="https://x.com/Veniceai">@Veniceai</a></footer>
  </div></main>;
}
