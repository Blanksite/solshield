import Link from "next/link";
import type { Metadata } from "next";
import { Shield, Lock, ArrowLeft, Download, ExternalLink } from "lucide-react";
import ThemeToggleButton from "@/components/ThemeToggleButton";

export const metadata: Metadata = {
  title: "Privacy Policy — SolShield Browser Guard & Protocol",
  description:
    "Dual-Lane Privacy Policy for SolShield Browser Guard (Chrome MV3 Extension) and sol-shield.xyz.",
  alternates: {
    canonical: "https://sol-shield.xyz/privacy",
  },
};

export default function PrivacyPolicyPage() {
  return (
    <main className="solshield-subpage min-h-screen bg-[#07090F] text-[#F1F5F9] px-5 sm:px-8 py-12 selection:bg-[#2934FF] selection:text-white">
      <div className="max-w-3xl mx-auto">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-8 border-b border-white/10">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-[13px] font-mono uppercase tracking-[0.08em] text-[#93C5FD] hover:text-white transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to sol-shield.xyz</span>
          </Link>
          <div className="flex items-center gap-2.5">
            <span className="text-[12px] font-mono uppercase tracking-[0.08em] px-3 py-1 border border-white/15 text-slate-300">
              Updated December 2, 2026
            </span>
            <ThemeToggleButton />
          </div>
        </div>

        <header className="mt-8 mb-10">
          <div className="inline-flex items-center gap-2 px-3 py-1 bg-[#2934FF]/15 border border-[#2934FF]/40 text-[#93C5FD] text-[11.5px] font-mono uppercase tracking-[0.08em] mb-4">
            <Shield className="w-3.5 h-3.5" />
            <span>Dual-Lane Privacy Architecture</span>
          </div>
          <h1 className="text-[32px] sm:text-[40px] font-medium tracking-[-0.03em] leading-[1.1]">
            SolShield® &amp; Browser Guard Privacy Policy
          </h1>
          <p className="mt-4 text-[16px] text-slate-300 leading-relaxed">
            SolShield inspects supported wallet requests before signing.
            Remote checks can process a hostname, public wallet address, transaction,
            or audit target. Private keys and seed phrases stay in your wallet.
          </p>
        </header>

        <div className="space-y-8 text-[15px] leading-relaxed text-slate-300">
          <section className="p-6 border border-white/12 bg-[#0B101B]">
            <h2 className="text-[18px] font-semibold text-white mb-3 flex items-center gap-2">
              <Lock className="w-4 h-4 text-[#2934FF]" />
              <span>1. What Browser Guard Collects</span>
            </h2>
            <ul className="list-disc pl-5 space-y-2">
              <li>
                <strong>Site and wallet activity.</strong> Browser Guard reads the
                requesting site&apos;s hostname when reviewing a supported wallet
                request. Opening the popup also uses the active tab&apos;s hostname
                to show its domain status.
              </li>
              <li>
                <strong>Signing requests.</strong> Depending on the wallet method,
                Browser Guard inspects public wallet addresses, assets, amounts,
                spending permissions, or the message or structured data the site
                asks you to sign. Your wallet handles the final signature.
              </li>
              <li>
                <strong>No private keys or seed phrases:</strong> SolShield wraps
                public provider signing boundaries without custody and never has
                access to private key material.
              </li>
              <li>
                <strong>Local-only clipboard, bookmarklet &amp; address-poisoning shield.</strong>{" "}
                Browser Guard inspects copy/paste events and{" "}
                <code className="font-mono text-[#93C5FD]">javascript:</code> anchor drags
                strictly in-memory inside the active tab to warn against lookalike address
                poisoning, clipboard hijackers, ClickFix terminal traps, and session-stealing
                bookmarklets. Clipboard contents and copied addresses are{" "}
                <strong>never persisted to disk or transmitted to any remote server</strong>.
              </li>
              <li>
                <strong>Local review history.</strong> Browser Guard keeps up to
                20 recent review summaries in your browser, including the hostname,
                time, wallet method, risk assessment, and your decision to approve
                or reject the request. You can clear this history in the popup.
              </li>
            </ul>
          </section>

          <section className="p-6 border border-white/12 bg-[#0B101B]">
            <h2 className="text-[18px] font-semibold text-white mb-3">
              2. Chrome Manifest V3 Permissions Explained
            </h2>
            <ul className="list-disc pl-5 space-y-2">
              <li>
                <code className="font-mono text-[#93C5FD]">http://*/*</code> &amp;{" "}
                <code className="font-mono text-[#93C5FD]">https://*/*</code>{" "}
                (MAIN &amp; ISOLATED content scripts) lets Browser Guard review
                supported requests sent through the wallet providers it wraps and
                detect local phishing/bookmarklet traps on web pages. Your wallet
                controls signing and may receive requests through other paths.
              </li>
              <li>
                <strong>Isolated approval verification:</strong> Each tab initializes an
                ephemeral per-document HMAC-SHA256 key at{" "}
                <code className="font-mono text-[#93C5FD]">document_start</code> so review
                decisions confirmed in the extension&apos;s isolated popup window cannot be
                forged by page scripts — without using{" "}
                <code className="font-mono text-[#93C5FD]">externally_connectable</code>{" "}
                or exposing background APIs to web pages.
              </li>
              <li>
                <code className="font-mono text-[#93C5FD]">storage</code>: Stores
                your personal allow/block lists, network preference (Mainnet vs
                Devnet), strict mode flag, optional BYOK Venice key, and the last
                20 local verdicts on-device.
              </li>
              <li>
                <code className="font-mono text-[#93C5FD]">activeTab</code>: Reads
                the current tab&apos;s stripped hostname strictly when you click
                the extension popup icon to display Domain Guard status.
              </li>
              <li>
                <code className="font-mono text-[#93C5FD]">host_permissions</code>{" "}
                (<code className="font-mono text-[#93C5FD]">sol-shield.xyz</code> &amp;
                Solana public RPCs): Enables the MV3 service worker to run unsigned
                transaction simulation and zero-retention risk checks.
              </li>
            </ul>
          </section>

          <section className="p-6 border border-white/12 bg-[#0B101B]">
            <h2 className="text-[18px] font-semibold text-white mb-3">
              3. What remote checks send
            </h2>
            <p className="mb-3">
              Offline bytecode decoding, typosquat Levenshtein checks, homoglyph
              folding, SIWS cross-domain checks, and batch analysis run 100%
              locally in your browser first.
            </p>
            <p>
              For remote checks, Browser Guard contacts sol-shield.xyz by default.
              You can choose your own backend in Settings.
            </p>
            <ul className="list-disc pl-5 space-y-2 mt-2">
              <li>
                <strong>Site reputation.</strong> When a lookup is needed, the
                backend receives the hostname, your configured trusted and blocked
                domain lists, and your optional Venice API key if supplied.
                SolShield can send the hostname and its risk signals to Venice AI
                for a reputation check.
              </li>
              <li>
                <strong>Transaction review.</strong> For a supported check, the
                backend receives the serialized Solana transaction selected for
                inspection or the EVM request payload and, if configured, your
                Venice API key. SolShield can send the Solana transaction to an
                RPC provider for simulation and decoded transaction details to
                Venice AI for a risk explanation. For EVM requests, it can look up
                a contract referenced in the request.
              </li>
              <li>
                <strong>Rate limiting.</strong> The SolShield API uses the client
                IP address supplied by its hosting proxy, when available, to
                limit request frequency and protect the service from abuse.
                Deployments with a hosted Privacy Watch worker also use a keyed hash
                of the network identifier to limit simultaneous registrations.
              </li>
              <li>
                <strong>Privacy Watch in your browser.</strong> When you start a watch,
                your browser asks PublicNode for finalized Solana activity. PublicNode
                receives your IP address, the public wallet address you enter, and
                transaction signatures it looks up. The watched address, recent history,
                and alerts are saved in this browser. The watch expires after 24 hours.
                Stop the watch to remove its local data sooner.
              </li>
            </ul>
          </section>

          <section className="p-6 border border-white/12 bg-[#0B101B]">
            <h2 className="text-[18px] font-semibold text-white mb-3">4. BYOK and BuildCheck Reports</h2>
            <p>
              The web app keeps your Venice AI key in the current tab&apos;s session storage.
              Browser Guard saves its key in local extension storage. For requested inference,
              SolShield receives the key and relays it to Venice AI.
            </p>
            <p className="mt-3">
              Public BuildCheck permalinks expire after seven days. BuildCheck scans using BYOK
              or a custom model stay outside shared result storage, public reports, and feeds.
            </p>
          </section>

          <section className="p-6 border border-white/12 bg-[#0B101B]">
            <h2 className="text-[18px] font-semibold text-white mb-3">5. Chrome Web Store Limited Use</h2>
            <p>
              SolShield handles Browser Guard user data in accordance with the{" "}
              <a className="text-[#93C5FD] underline" href="https://developer.chrome.com/docs/webstore/program-policies/limited-use">
                Chrome Web Store User Data Policy and its Limited Use requirements
              </a>. We use this data to provide, secure, and improve the wallet
              request review feature. We do not sell it or use it for advertising,
              creditworthiness assessments, or lending decisions.
            </p>
          </section>

          <section className="p-6 border border-white/12 bg-[#0B101B]">
            <h2 className="text-[18px] font-semibold text-white mb-3">
              6. Source Transparency &amp; Contact
            </h2>
            <p className="mb-3">
              Every line of SolShield&apos;s parser, provider wrapper, and API is
              open-source MIT software. For privacy questions, security disclosures,
              or data deletion requests, contact us via{" "}
              <a
                href="https://github.com/Blanksite/solshield/issues"
                target="_blank"
                rel="noreferrer"
                className="text-[#93C5FD] underline"
              >
                GitHub Issues
              </a>{" "}
              or{" "}
              <a
                href="https://x.com/usesolshield"
                target="_blank"
                rel="noreferrer"
                className="text-[#93C5FD] underline"
              >
                @usesolshield
              </a>
              .
            </p>
            <div className="flex flex-wrap gap-3">
              <a
                href="/downloads/solshield-browser-guard-v0.5.0.zip"
                download
                className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#2934FF] text-white text-[13px] font-mono uppercase tracking-[0.06em] hover:opacity-95 transition-opacity"
              >
                <Download className="w-4 h-4" />
                <span>Download MV3 Extension v0.5.0</span>
              </a>
              <a
                href="https://github.com/Blanksite/solshield/tree/main/extension"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2 px-4 py-2.5 border border-white/25 text-[13px] font-mono uppercase tracking-[0.06em] hover:border-[#2934FF] transition-colors"
              >
                <span>Inspect Extension Source</span>
                <ExternalLink className="w-4 h-4" />
              </a>
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
