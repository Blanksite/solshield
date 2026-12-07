import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, ArrowUpRight, Fingerprint, Radio, ScanLine } from "lucide-react";
import ThemeToggleButton from "@/components/ThemeToggleButton";
import { LanguageSelect, Translated } from "@/components/SiteLanguage";
import s from "./agents.module.css";

export const metadata: Metadata = {
  title: "Security Agents | SolShield",
  description: "Review unsigned claims, investigate wallet transactions and monitor Helius Privacy Rings activity.",
  alternates: { canonical: "/agents" },
};
const agents = [
  { title: "Airdrop Review", icon: ScanLine, network: "Solana + EVM",
    description: { en: "Before you sign, inspect the claim for outgoing assets, token allowances and changes of authority.", id: "Sebelum menandatangani klaim, periksa aset yang akan keluar, izin penggunaan token, dan perubahan pemegang kendali.", nl: "Bekijk vóór je een claim ondertekent welke tegoeden worden verstuurd en wie toestemming krijgt om tokens te gebruiken of te beheren.", fr: "Avant de signer, vérifiez quels actifs seront envoyés, qui pourra dépenser vos jetons et si les droits de contrôle changent." },
    action: { en: "Check a claim", id: "Periksa klaim", nl: "Claim controleren", fr: "Vérifier une demande" }, href: "/airdrop" },
  { title: "Wallet Incident Analyst", icon: Fingerprint, network: "Solana + EVM",
    description: { en: "Start with a public X post, wallet or transaction. Trace the transfers and inspect the receipts behind each finding.", id: "Mulai dari postingan X publik, alamat dompet, atau transaksi. Ikuti aliran dana dan buka bukti untuk setiap temuan.", nl: "Begin met een openbaar X-bericht, walletadres of transactie. Volg de overboekingen en bekijk het bewijs voor elke bevinding.", fr: "Partez d’une publication X publique, d’une adresse de portefeuille ou d’une transaction. Suivez les transferts et vérifiez les preuves de chaque constat." },
    action: { en: "Investigate an incident", id: "Telusuri insiden", nl: "Incident onderzoeken", fr: "Examiner un incident" }, href: "/wallet-incident" },
  { title: "Privacy Watch", icon: Radio, network: "Helius Privacy Rings",
    description: { en: "Follow finalized Privacy Rings activity for a public Solana address and see which payments reveal their amount.", id: "Ikuti transaksi Privacy Rings yang sudah final untuk alamat Solana publik dan lihat pembayaran mana yang menampilkan jumlahnya.", nl: "Volg definitieve Privacy Rings-transacties voor een openbaar Solana-adres en bekijk bij welke betalingen het bedrag zichtbaar is.", fr: "Suivez les transactions Privacy Rings finalisées d’une adresse Solana publique et voyez quels paiements révèlent leur montant." },
    action: { en: "Watch an address", id: "Pantau alamat", nl: "Adres volgen", fr: "Suivre une adresse" }, href: "/privacy-check/watch" },
];
export default function AgentsPage() {
  return <main className={s.page}><div className={s.shell}>
    <nav className={s.nav}><Link href="/"><img src="/logo.jpg" alt="" width="30" height="30"/> SolShield</Link><div style={{ display: "inline-flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}><Link href="/"><ArrowLeft size={15}/> <Translated en="Home" id="Beranda" nl="Start" fr="Accueil" /></Link><LanguageSelect /><ThemeToggleButton /></div></nav>
    <header className={s.hero}><div><h1><Translated en="Security agents" id="Asisten keamanan" nl="Beveiligingsassistenten" fr="Assistants de sécurité" /></h1>
      <p><Translated en="Check a claim before signing and trace a transaction after it settles." id="Periksa klaim sebelum menandatangani dan telusuri dana setelah transaksi selesai." nl="Controleer een claim voordat je ondertekent en volg het geld zodra een transactie is afgerond." fr="Vérifiez une demande avant de signer et suivez les fonds une fois la transaction confirmée." /></p></div></header>
    <div className={s.grid}>{agents.map(({ title, icon: Icon, network, description, action, href }) => <article key={href} className={s.card}>
      <div className={s.meta}><Icon size={24} aria-hidden="true"/><span>{network}</span></div><h2>{title}</h2><p><Translated {...description} /></p>
      <Link href={href}><Translated {...action} /> <ArrowUpRight size={17} aria-hidden="true"/></Link>
    </article>)}</div>
    <footer className={s.footer}>Built in Venice · <a href="https://x.com/Veniceai">@Veniceai</a></footer>
  </div></main>;
}
