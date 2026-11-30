"use client";

import Link from "next/link";
import {
  ArrowUpRight,
  Download,
  FileArchive,
  Globe2,
  Layers,
  LockKeyhole,
  Puzzle,
  Settings2,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import styles from "./SecuritySuite.module.css";

export interface ArchitecturalProofStripProps {
  lang: "en" | "id";
  darkMode: boolean;
}

export default function ArchitecturalProofStrip({
  lang,
  darkMode,
}: ArchitecturalProofStripProps) {
  const en = lang === "en";

  return (
    <section
      id="browser-guard"
      aria-labelledby="browser-guard-heading"
      className={styles.proof + " " + (darkMode ? styles.dark : styles.light)}
    >
      <div className="mx-auto max-w-[1440px] space-y-6 px-5 py-12 sm:px-8 sm:py-16 xl:px-12">
        <div className={styles.proofGrid}>
          <div className={styles.proofMetric}>
            <Layers aria-hidden="true" size={20} />
            <strong>{en ? "8 chains" : "8 chain"}</strong>
            <span>{en ? "Solana and 7 EVM networks" : "Solana dan 7 jaringan EVM"}</span>
          </div>
          <div className={styles.proofMetric}>
            <Terminal aria-hidden="true" size={20} />
            <strong>Read-only MCP</strong>
            <span>{en ? "Pre-sign checks for AI agents" : "Pemeriksaan pra-sign untuk AI agent"}</span>
          </div>
          <div className={styles.proofMetric}>
            <LockKeyhole aria-hidden="true" size={20} />
            <strong>Zero retention</strong>
            <span>{en ? "Inference via Venice AI" : "Inference lewat Venice AI"}</span>
          </div>
          <div className={styles.proofMetric}>
            <Globe2 aria-hidden="true" size={20} />
            <strong>{en ? "4 channels" : "4 kanal"}</strong>
            <nav aria-label={en ? "Use SolShield" : "Buka SolShield"} className={styles.channelLinks}>
              <Link href="/buildcheck">Web</Link>
              <a href="https://x.com/usesolshield" target="_blank" rel="noreferrer">X</a>
              <a href="https://t.me/UseSolShieldBot" target="_blank" rel="noreferrer">Telegram</a>
              <Link href="/agent-firewall">MCP</Link>
            </nav>
          </div>
        </div>

        <div className={styles.browserCard}>
          <div className="min-w-0">
            <div className="mb-4 flex flex-wrap items-center gap-3">
              <span className={styles.featureIcon}><ShieldCheck aria-hidden="true" size={24} /></span>
              <span className={styles.eyebrow}>Chrome MV3 · Beta v0.3.2</span>
            </div>
            <h2 id="browser-guard-heading" className={styles.browserTitle}>SolShield Browser Guard</h2>
            <p className={styles.cardDescription}>
              {en
                ? "Review supported Solana and EVM requests, then confirm the details in your wallet."
                : "Tinjau permintaan Solana dan EVM yang didukung, lalu periksa detailnya di wallet kamu."}
            </p>
            <div className="mt-5 flex flex-wrap items-center gap-2.5">
              <a
                href="/downloads/solshield-browser-guard-v0.3.2.zip"
                download
                className={styles.primaryAction}
              >
                <Download aria-hidden="true" size={17} />
                {en ? "Download extension (.zip)" : "Unduh ekstensi (.zip)"}
              </a>
              <Link href="/demos/browser-guard/index.html" className={styles.secondaryAction}>
                {en ? "Try the signing demo" : "Coba demo tanda tangan"}
                <ArrowUpRight aria-hidden="true" size={15} />
              </Link>
              <Link href="/privacy" className={styles.secondaryAction}>
                {en ? "Privacy policy" : "Kebijakan privasi"}
                <ArrowUpRight aria-hidden="true" size={15} />
              </Link>
            </div>
          </div>

          <div className={styles.installPanel}>
            <h3 className={styles.previewTitle}>{en ? "Install on Chrome" : "Pasang di Chrome"}</h3>
            <ol className={styles.installSteps}>
              <li>
                <FileArchive aria-hidden="true" size={18} />
                <span>{en ? "Extract the downloaded ZIP" : "Ekstrak file ZIP yang diunduh"}</span>
              </li>
              <li>
                <Settings2 aria-hidden="true" size={18} />
                <span>
                  <code>chrome://extensions</code>
                  <small>{en ? "Enable Developer mode" : "Aktifkan Developer mode"}</small>
                </span>
              </li>
              <li>
                <Puzzle aria-hidden="true" size={18} />
                <span>
                  {en ? "Select Load unpacked" : "Pilih Load unpacked"}
                  <small>{en ? "Choose the extracted dist/ folder" : "Pilih folder dist/ yang sudah diekstrak"}</small>
                </span>
              </li>
            </ol>
          </div>
        </div>
      </div>
    </section>
  );
}
