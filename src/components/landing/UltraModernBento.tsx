"use client";

import type { SiteLanguage } from "@/lib/site-language";
import { landingCopy } from "./landing-copy";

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
  lang: SiteLanguage;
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
    descriptionKey: "walletDetoxDesc" as const,
    icon: Wallet,
    tone: styles.utilityBlue,
  },
  {
    href: "/wallet-incident",
    title: "Wallet Incident Check",
    descriptionKey: "incidentDesc" as const,
    icon: ShieldAlert,
    tone: styles.utilityViolet,
  },
  {
    href: "/watchdog",
    title: "Proof-of-Ship Watchdog",
    descriptionKey: "watchdogDesc" as const,
    icon: Radar,
    tone: styles.utilityGreen,
  },
  {
    href: "/wallets",
    title: "Wallets to Watch",
    descriptionKey: "earlyBuyers" as const,
    icon: ScanLine,
    tone: styles.utilityViolet,
  },
];

export default function UltraModernBento({
  lang,
  darkMode,
  onOpenTxFirewall,
}: UltraModernBentoProps) {
  const copy = landingCopy[lang];

  return (
    <section
      aria-labelledby="security-suite-heading"
      className={styles.suite + " " + (darkMode ? styles.dark : styles.light)}
    >
      <div className="mx-auto max-w-[1440px] px-5 py-14 sm:px-8 sm:py-20 xl:px-12">
        <header className="mb-7 flex flex-wrap items-end justify-between gap-4 sm:mb-9">
          <div>
            <p className={styles.eyebrow}>{copy.suite}</p>
            <h2 id="security-suite-heading" className={styles.sectionTitle}>
              {copy.suiteTitle}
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
                {copy.openCheck}
                <ArrowUpRight aria-hidden="true" size={16} />
              </Link>
            </div>

            <div className="mt-4">
              <h3 className={styles.cardTitle}>{copy.devForensics}</h3>
              <p className={styles.cardDescription}>
                {copy.compareClaims}
              </p>
            </div>

            <div className={styles.preview + " " + "mt-5"}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className={styles.previewTitle}>{copy.evidence}</span>
                <span className={styles.routePill}>
                  <GitBranch aria-hidden="true" size={13} />
                  {copy.deployerTrace}
                </span>
              </div>
              <div className="mt-3 grid grid-cols-3 gap-2">
                {evidenceSources.map(({ title, source, icon: Icon }) => (
                  <div key={title} className={styles.evidenceCell}>
                    <Icon aria-hidden="true" size={17} />
                    <span className={styles.evidenceTitle}>{title === "Chain" ? copy.dataChain : title === "Code" ? copy.dataCode : title}</span>
                    <span className={styles.evidenceSource}>{source}</span>
                  </div>
                ))}
              </div>
            </div>

            <nav aria-label={copy.tools} className="mt-auto flex flex-wrap gap-x-5 gap-y-1 pt-4">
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
                {copy.openMcp} <ArrowUpRight aria-hidden="true" size={16} />
              </span>
            </div>

            <div className="mt-4">
              <h3 className={styles.cardTitle}>SolShield MCP</h3>
              <p className={styles.cardDescription}>
                {copy.tradingAgents}
              </p>
            </div>

            <div className={styles.preview + " " + "mt-5"}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className={styles.previewTitle}>{copy.toolCall}</span>
                <code className={styles.routePill}>/api/mcp</code>
              </div>
              <div className={styles.commandLine}>
                <span aria-hidden="true">›</span>
                <code>solshield_guard_trade()</code>
              </div>
              <div className={styles.blockResult}>
                <ShieldAlert aria-hidden="true" size={17} />
                <span className="min-w-0">
                  <strong>{copy.blocked}</strong>
                  <small>{copy.injection}</small>
                </span>
              </div>
            </div>

            <p className={styles.clientLine + " " + "mt-auto pt-4"}>
              Claude <span aria-hidden="true">·</span> Cursor <span aria-hidden="true">·</span> OpenClaw
            </p>
          </Link>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {utilityLinks.map(({ href, title, descriptionKey, icon: Icon, tone }) => (
            <Link href={href} className={styles.utility} key={href}>
              <span className={styles.utilityIcon + " " + tone}><Icon aria-hidden="true" size={20} /></span>
              <span className="min-w-0">
                <strong className={styles.utilityTitle}>{title}</strong>
                <span className={styles.utilityDescription}>{copy[descriptionKey]}</span>
              </span>
              <ArrowUpRight className={styles.utilityArrow} aria-hidden="true" size={17} />
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}
