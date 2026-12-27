import PolicyText from "./PolicyText";
import { browserGuardDownloadUrl, browserGuardVersion } from "@/lib/browser-guard-release";
import { ToolText } from "@/components/ToolText";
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
            <span><ToolText text={"Back to sol-shield.xyz"} /></span>
          </Link>
          <div className="flex items-center gap-2.5">
            <span className="text-[12px] font-mono uppercase tracking-[0.08em] px-3 py-1 border border-white/15 text-slate-300">
              <PolicyText line="updated" />
            </span>
            <ThemeToggleButton />
          </div>
        </div>

        <header className="mt-8 mb-10">
          <div className="inline-flex items-center gap-2 px-3 py-1 bg-[#2934FF]/15 border border-[#2934FF]/40 text-[#93C5FD] text-[11.5px] font-mono uppercase tracking-[0.08em] mb-4">
            <Shield className="w-3.5 h-3.5" />
            <span><ToolText text={"Dual-Lane Privacy Architecture"} /></span>
          </div>
          <h1 className="text-[32px] sm:text-[40px] font-medium tracking-[-0.03em] leading-[1.1]">
            <ToolText text={"SolShield® & Browser Guard Privacy Policy"} />
          </h1>
          <p className="mt-4 text-[16px] text-slate-300 leading-relaxed">
            <ToolText text={"SolShield inspects supported wallet requests before signing. Remote checks can process a hostname, public wallet address, transaction, or audit target. Private keys and seed phrases stay in your wallet."} />
          </p>
        </header>

        <div className="space-y-8 text-[15px] leading-relaxed text-slate-300">
          <section className="p-6 border border-white/12 bg-[#0B101B]">
            <h2 className="text-[18px] font-semibold text-white mb-3 flex items-center gap-2">
              <Lock className="w-4 h-4 text-[#2934FF]" /> <PolicyText line="collectionTitle" /></h2>
            <ul className="list-disc pl-5 space-y-2">
              <li><PolicyText line="collection1" /></li>
              <li><PolicyText line="collection2" /></li>
              <li><PolicyText line="collection3" /></li>
              <li><PolicyText line="collection4" /></li>
              <li><PolicyText line="collection5" /></li>
              <li><PolicyText line="claimOnly" /></li>
            </ul>
          </section>

          <section className="p-6 border border-white/12 bg-[#0B101B]">
            <h2 className="text-[18px] font-semibold text-white mb-3"><PolicyText line="permissionsTitle" /></h2>
            <ul className="list-disc pl-5 space-y-2">
              <li><PolicyText line="permissions1" /></li>
              <li><PolicyText line="permissions2" /></li>
              <li><PolicyText line="permissions3" /></li>
              <li><PolicyText line="permissions4" /></li>
              <li><PolicyText line="permissions5" /></li>
            </ul>
          </section>

          <section className="p-6 border border-white/12 bg-[#0B101B]">
            <h2 className="text-[18px] font-semibold text-white mb-3"><PolicyText line="remoteTitle" /></h2>
            <p className="mb-3"><PolicyText line="remote1" /></p>
            <p><PolicyText line="remote2" /></p>
            <ul className="list-disc pl-5 space-y-2 mt-2">
              <li><PolicyText line="remote3" /></li>
              <li><PolicyText line="remote4" /></li>
              <li><PolicyText line="remote5" /></li>
              <li><PolicyText line="visits" /></li>
              <li><PolicyText line="remote6" /></li>
              <li><PolicyText line="detoxScan" /></li>
              <li><PolicyText line="detoxMonitor" /></li>
            </ul>
          </section>

          <section className="p-6 border border-white/12 bg-[#0B101B]">
            <h2 className="text-[18px] font-semibold text-white mb-3"><PolicyText line="byokTitle" /></h2>
            <p><PolicyText line="byok1" /></p>
            <p className="mt-3"><PolicyText line="byok2" /></p>
          </section>

          <section className="p-6 border border-white/12 bg-[#0B101B]">
            <h2 className="text-[18px] font-semibold text-white mb-3"><PolicyText line="limitedTitle" /></h2>
            <p><PolicyText line="limited1" /></p>
          </section>

          <section className="p-6 border border-white/12 bg-[#0B101B]">
            <h2 className="text-[18px] font-semibold text-white mb-3"><PolicyText line="contactTitle" /></h2>
            <p className="mb-3"><PolicyText line="contact1" /></p>
            <div className="flex flex-wrap gap-3">
              <a
                href={browserGuardDownloadUrl}
                download
                className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#2934FF] text-white text-[13px] font-mono uppercase tracking-[0.06em] hover:opacity-95 transition-opacity"
              >
                <Download className="w-4 h-4" />
                <span><PolicyText line="download" /> v{browserGuardVersion} (ZIP)</span>
              </a>
              <a
                href="https://github.com/Blanksite/solshield/tree/main/extension"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2 px-4 py-2.5 border border-white/25 text-[13px] font-mono uppercase tracking-[0.06em] hover:border-[#2934FF] transition-colors"
              >
                <span><PolicyText line="inspect" /></span>
                <ExternalLink className="w-4 h-4" />
              </a>
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
