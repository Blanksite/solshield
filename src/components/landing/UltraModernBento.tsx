"use client";

import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
  Binary,
  Code2,
  GitBranch,
  Globe2,
  Radar,
  ScanLine,
  ShieldAlert,
  Terminal,
  Wallet,
} from "lucide-react";
import styles from "./SecuritySuite.module.css";

export interface UltraModernBentoProps {
  lang: "en" | "id";
  darkMode: boolean;
  onOpenTxFirewall: () => void;
}

const evidenceSources = [
  { title: "Code", source: "GitHub", icon: Code2 },
  { title: "Chain", source: "RPC", icon: Binary },
  { title: "Web", source: "Chromium", icon: Globe2 },
];

const utilityLinks = [
  {
    href: "/wallet-detox",
    title: "Wallet Detox",
    en: "Review and revoke risky approvals.",
    id: "Cek dan cabut approval berisiko.",
    icon: Wallet,
    tone: styles.utilityBlue,
  },
  {
    href: "/wallet-incident",
    title: "Wallet Incident Check",
    en: "Trace what moved in a Solana or EVM transaction.",
    id: "Lacak perpindahan aset di transaksi Solana atau EVM.",
    icon: ShieldAlert,
    tone: styles.utilityViolet,
  },
  {
    href: "/watchdog",
    title: "Proof-of-Ship Watchdog",
    en: "Monitor changes on-chain, on the web, and on GitHub.",
    id: "Pantau perubahan on-chain, situs web, dan GitHub.",
    icon: Radar,
    tone: styles.utilityGreen,
  },
  {
    href: "/wallets",
    title: "Wallets to Watch",
    en: "Follow early buyers and wallet activity.",
    id: "Pantau pembeli awal dan aktivitas wallet.",
    icon: ScanLine,
    tone: styles.utilityViolet,
  },
];

export default function UltraModernBento({
  lang,
  darkMode,
  onOpenTxFirewall,
}: UltraModernBentoProps) {
  const en = lang === "en";

  return (
    <section
      aria-labelledby="security-suite-heading"
      className={styles.suite + " " + (darkMode ? styles.dark : styles.light)}
    >
      <div className="mx-auto max-w-[1440px] px-5 py-14 sm:px-8 sm:py-20 xl:px-12">
        <header className="mb-7 flex flex-wrap items-end justify-between gap-4 sm:mb-9">
          <div>
            <p className={styles.eyebrow}>{en ? "SolShield security suite" : "Rangkaian keamanan SolShield"}</p>
            <h2 id="security-suite-heading" className={styles.sectionTitle}>
              {en ? "Every attack surface. One engine." : "Satu mesin untuk berbagai risiko."}
            </h2>
          </div>

          <a
            href="https://github.com/veniceai/builtinvenice/pull/194"
            target="_blank"
            rel="noreferrer"
            className={styles.referenceLink}
          >
            Built in Venice <ArrowUpRight aria-hidden="true" size={16} />
          </a>
        </header>

        <div className="grid gap-4 lg:grid-cols-[1.18fr_1fr]">
          <article className={styles.feature + " " + styles.buildFeature}>
            <div className="flex flex-wrap items-start justify-between gap-4">
              <span className={styles.featureIcon}><ScanLine aria-hidden="true" size={23} /></span>
              <Link className={styles.primaryAction} href="/buildcheck">
                {en ? "Open BuildCheck" : "Buka BuildCheck"}
                <ArrowUpRight aria-hidden="true" size={16} />
              </Link>
            </div>

            <div className="mt-4">
              <h3 className={styles.cardTitle}>BuildCheck &amp; Dev Forensics</h3>
              <p className={styles.cardDescription}>
                {en
                  ? "Check a project’s claims against its code, on-chain activity, and live website."
                  : "Bandingkan klaim proyek dengan kode, aktivitas on-chain, dan situsnya."}
              </p>
            </div>

            <div className={styles.preview + " " + "mt-5"}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className={styles.previewTitle}>{en ? "Evidence sources" : "Sumber bukti"}</span>
                <span className={styles.routePill}>
                  <GitBranch aria-hidden="true" size={13} />
                  {en ? "Deployer trace" : "Jejak deployer"}
                </span>
              </div>
              <div className="mt-3 grid grid-cols-3 gap-2">
                {evidenceSources.map(({ title, source, icon: Icon }) => (
                  <div key={title} className={styles.evidenceCell}>
                    <Icon aria-hidden="true" size={17} />
                    <span className={styles.evidenceTitle}>{title}</span>
                    <span className={styles.evidenceSource}>{source}</span>
                  </div>
                ))}
              </div>
            </div>

            <nav aria-label={en ? "BuildCheck tools" : "Alat BuildCheck"} className="mt-auto flex flex-wrap gap-x-5 gap-y-1 pt-4">
              <Link href="/dev-lineage" className={styles.inlineAction}>Dev Lineage <ArrowUpRight aria-hidden="true" size={14} /></Link>
              <Link href="/autopsy" className={styles.inlineAction}>Rug Autopsy <ArrowUpRight aria-hidden="true" size={14} /></Link>
              <button type="button" onClick={onOpenTxFirewall} className={styles.inlineAction}>
                Tx Sandbox <ArrowRight aria-hidden="true" size={14} />
              </button>
            </nav>
          </article>

          <Link href="/agent-firewall" className={styles.feature + " " + styles.agentFeature}>
            <div className="flex flex-wrap items-start justify-between gap-4">
              <span className={styles.featureIcon}><Terminal aria-hidden="true" size={22} /></span>
              <span className={styles.secondaryAction}>
                {en ? "Open MCP" : "Buka MCP"} <ArrowUpRight aria-hidden="true" size={16} />
              </span>
            </div>

            <div className="mt-4">
              <h3 className={styles.cardTitle}>SolShield MCP</h3>
              <p className={styles.cardDescription}>
                {en
                  ? "Give trading agents a read-only security check before they sign."
                  : "Beri trading agent pemeriksaan keamanan read-only sebelum sign."}
              </p>
            </div>

            <div className={styles.preview + " " + "mt-5"}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className={styles.previewTitle}>{en ? "Example tool call" : "Contoh pemanggilan tool"}</span>
                <code className={styles.routePill}>/api/mcp</code>
              </div>
              <div className={styles.commandLine}>
                <span aria-hidden="true">›</span>
                <code>solshield_guard_trade()</code>
              </div>
              <div className={styles.blockResult}>
                <ShieldAlert aria-hidden="true" size={17} />
                <span className="min-w-0">
                  <strong>{en ? "Blocked" : "Diblokir"}</strong>
                  <small>{en ? "Prompt injection and a lookalike domain" : "Prompt injection dan domain tiruan"}</small>
                </span>
              </div>
            </div>

            <p className={styles.clientLine + " " + "mt-auto pt-4"}>
              Claude <span aria-hidden="true">·</span> Cursor <span aria-hidden="true">·</span> OpenClaw
            </p>
          </Link>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {utilityLinks.map(({ href, title, en: english, id, icon: Icon, tone }) => (
            <Link href={href} className={styles.utility} key={href}>
              <span className={styles.utilityIcon + " " + tone}><Icon aria-hidden="true" size={20} /></span>
              <span className="min-w-0">
                <strong className={styles.utilityTitle}>{title}</strong>
                <span className={styles.utilityDescription}>{en ? english : id}</span>
              </span>
              <ArrowUpRight className={styles.utilityArrow} aria-hidden="true" size={17} />
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}
