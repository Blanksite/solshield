"use client";

import type { SiteLanguage } from "@/lib/site-language";
import { browserGuardDownloadUrl, browserGuardStoreUrl, browserGuardVersion } from "@/lib/browser-guard-release";
import { landingCopy } from "./landing-copy";

import Link from "next/link";
import {
  ArrowUpRight,
  Download,
  Globe2,
  Layers,
  LockKeyhole,
  Puzzle,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import styles from "./SecuritySuite.module.css";

export interface ArchitecturalProofStripProps {
  lang: SiteLanguage;
  darkMode: boolean;
  standalone?: boolean;
}

export default function ArchitecturalProofStrip({
  lang,
  darkMode,
  standalone = false,
}: ArchitecturalProofStripProps) {
  const copy = landingCopy[lang];
  const Container = standalone ? "main" : "section";
  const Heading = standalone ? "h1" : "h2";

  return (
    <Container
      id="browser-guard"
      aria-labelledby="browser-guard-heading"
      className={styles.proof + " " + (darkMode ? styles.dark : styles.light)}
    >
      <div className="mx-auto max-w-[1440px] space-y-6 px-5 py-12 sm:px-8 sm:py-16 xl:px-12">
        {!standalone && <div className={styles.proofGrid}>
          <div className={styles.proofMetric}>
            <Layers aria-hidden="true" size={20} />
            <strong>{copy.chains}</strong>
            <span>{copy.chainOverview}</span>
          </div>
          <div className={styles.proofMetric}>
            <Terminal aria-hidden="true" size={20} />
            <strong>{copy.mcpReadOnly}</strong>
            <span>{copy.agentChecks}</span>
          </div>
          <div className={styles.proofMetric}>
            <LockKeyhole aria-hidden="true" size={20} />
            <strong>{copy.zeroRetention}</strong>
            <span>{copy.veniceAnalysis}</span>
          </div>
          <div className={styles.proofMetric}>
            <Globe2 aria-hidden="true" size={20} />
            <strong>{copy.channels}</strong>
            <nav aria-label={copy.useSolshield} className={styles.channelLinks}>
              <Link href="/buildcheck">Web</Link>
              <a href="https://x.com/usesolshield" target="_blank" rel="noreferrer">X</a>
              <a href="https://t.me/UseSolShieldBot" target="_blank" rel="noreferrer">Telegram</a>
              <Link href="/agent-firewall">MCP</Link>
            </nav>
          </div>
        </div>}

        <div className={styles.browserCard}>
          <div className="min-w-0">
            <div className="mb-4 flex flex-wrap items-center gap-3">
              <span className={styles.featureIcon}><ShieldCheck aria-hidden="true" size={24} /></span>
              <span className={styles.eyebrow}>Chrome extension</span>
            </div>
            <Heading id="browser-guard-heading" className={styles.browserTitle}>SolShield Browser Guard</Heading>
            <p className={styles.cardDescription}>
              {copy.extensionIntro}
            </p>
            <p className={styles.cardDescription}>
              <strong className="text-[var(--suite-text)]">Claim Only</strong> {copy.claimOnly}
            </p>
          </div>
          <div className="min-w-0">
            <a href={browserGuardStoreUrl} target="_blank" rel="noreferrer" className={styles.primaryAction}>
              <Puzzle aria-hidden="true" size={17} />
              {copy.addChrome}
            </a>
            <p className={styles.cardDescription}>{copy.storeNote}</p>
            <details className={styles.byHand}>
              <summary>{copy.byHand}</summary>
              <p className={styles.cardDescription}>{copy.byHandNote}</p>
              <a href={browserGuardDownloadUrl} download className={styles.secondaryAction}>
                <Download aria-hidden="true" size={15} />
                {copy.downloadChrome} v{browserGuardVersion} (ZIP)
              </a>
              <p className={styles.cardDescription}>
                {copy.unzipChrome} <code className="whitespace-nowrap">chrome://extensions</code>{copy.loadChrome}
              </p>
            </details>
            <div className="mt-4 flex flex-wrap items-center gap-2.5">
              <Link href="/demos/browser-guard/index.html" className={styles.secondaryAction}>
                {copy.demo}
                <ArrowUpRight aria-hidden="true" size={15} />
              </Link>
              <Link href="/privacy" className={styles.secondaryAction}>
                {copy.privacyPolicy}
                <ArrowUpRight aria-hidden="true" size={15} />
              </Link>
            </div>
          </div>
        </div>
      </div>
    </Container>
  );
}
