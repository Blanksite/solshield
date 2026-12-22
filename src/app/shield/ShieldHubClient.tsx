"use client";

import { useOptionalSiteLanguage } from "@/components/SiteLanguage";


import { WalletLabel } from "@/components/tools/WalletLabel";
import { useToolText } from "@/components/tools/ToolText";
import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  Copy,
  LoaderCircle,
  Search,
  ShieldCheck,
} from "lucide-react";
import {
  SHIELD_TIERS,
  getShieldTierRateMultiplier,
  type ShieldHolderVerification,
  type ShieldSupplyTelemetry,
} from "@/lib/shield-tier";
import { SHIELD_LAUNCH_MINT } from "@/lib/token-config";
import ThemeToggleButton from "@/components/ThemeToggleButton";
import ShieldBurnPanel from "@/components/shield/ShieldBurnPanel";

const mintCopy = {
  en: {
    address: "Contract (Solana)",
    copy: "Copy",
    copied: "Copied",
    copyError: "Select to copy",
    intro: "Check the balance of the current $SHIELD mint in your wallet. Basic project and wallet checks are free.",
    mintAuth: "Mint authority",
    freezeAuth: "Freeze authority",
    revoked: "Revoked",
    active: "Active",
    total: "Circulating supply",
    tiers: "Compare holder tiers",
    wallets: "Wallet Tracker slots",
    projects: "Watchdog projects",
    rate: "API rate multiplier",
    detox: "Monitor 2 wallets for free, or up to 20 with at least 1,000,000 $SHIELD. Email reminders are available on both plans.",
  },
  id: {
    address: "Kontrak (Solana)",
    copy: "Salin",
    copied: "Disalin",
    copyError: "Pilih untuk salin",
    intro: "Cek saldo mint $SHIELD saat ini di wallet kamu. Pemeriksaan dasar proyek dan wallet gratis.",
    mintAuth: "Otoritas mint",
    freezeAuth: "Otoritas freeze",
    revoked: "Dicabut",
    active: "Aktif",
    total: "Suplai beredar",
    tiers: "Bandingkan tier holder",
    wallets: "Slot Wallet Tracker",
    projects: "Proyek Watchdog",
    rate: "Pengali batas API",
    detox: "Pantau 2 wallet gratis, atau hingga 20 dengan minimal 1.000.000 $SHIELD. Keduanya mendapat pengingat email.",
  },
  nl: {
    address: "Contract (Solana)",
    copy: "Kopiëren",
    copied: "Gekopieerd",
    copyError: "Selecteer om te kopiëren",
    intro: "Controleer het saldo van de huidige $SHIELD-mint in je wallet. Basiscontroles voor projecten en wallets zijn gratis.",
    mintAuth: "Mint-autoriteit",
    freezeAuth: "Freeze-autoriteit",
    revoked: "Ingetrokken",
    active: "Actief",
    total: "Circulerende voorraad",
    tiers: "Vergelijk houderniveaus",
    wallets: "Wallet Tracker-plaatsen",
    projects: "Watchdog-projecten",
    rate: "Factor voor API-limiet",
    detox: "Volg gratis 2 wallets, of maximaal 20 met minstens 1.000.000 $SHIELD. E-mailherinneringen zijn bij beide inbegrepen.",
  },
  fr: {
    address: "Contrat (Solana)",
    copy: "Copier",
    copied: "Copié",
    copyError: "Sélectionner pour copier",
    intro: "Consultez le solde du mint $SHIELD actuel dans votre portefeuille. Les vérifications de base des projets et des portefeuilles sont gratuites.",
    mintAuth: "Autorité de mint",
    freezeAuth: "Autorité de gel",
    revoked: "Révoquée",
    active: "Active",
    total: "Offre en circulation",
    tiers: "Comparer les niveaux",
    wallets: "Places Wallet Tracker",
    projects: "Projets Watchdog",
    rate: "Multiplicateur de limite API",
    detox: "Suivez 2 wallets gratuitement, ou jusqu’à 20 avec au moins 1 000 000 de $SHIELD. Les deux formules incluent les rappels par e-mail.",
  },
} as const;

export default function ShieldHubClient({
  initialSupply,
}: {
  initialSupply: Omit<ShieldSupplyTelemetry, "mint">;
}) {
  const locale = useOptionalSiteLanguage()?.lang ?? "en";
  const mintText = mintCopy[locale];
  const fmtNum = (value: number | null | undefined) => value != null && Number.isFinite(value)
    ? value.toLocaleString(locale, { maximumFractionDigits: 2 }) : "—";
  const translate = useToolText();
  const [wallet, setWallet] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ShieldHolderVerification | null>(null);
  const [supply, setSupply] = useState(initialSupply);
  const [copyState, setCopyState] = useState<"copied" | "copyError" | null>(null);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("solshield:holder_wallet");
      if (saved) {
        setWallet(saved);
        void checkWallet(saved);
      }
    } catch {
      // ignore storage restrictions
    }
  }, []);

  async function checkWallet(addr: string) {
    const trimmed = addr.trim();
    if (!trimmed) {
      setError("Paste a Solana public wallet address to check your $SHIELD tier.");
      return;
    }
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const res = await fetch("/api/shield-tier", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ wallet: trimmed }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setResult(data as ShieldHolderVerification);
      if (data.supply) setSupply(data.supply);
      try {
        window.localStorage.setItem("solshield:holder_wallet", trimmed);
      } catch {
        // ignore
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Verification failed.");
    } finally {
      setLoading(false);
    }
  }

  async function unlinkWallet() {
    setLoading(true);
    setError(null);
    try {
      await fetch("/api/shield-tier", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clear: true }),
      });
      setWallet("");
      setResult(null);
      try {
        window.localStorage.removeItem("solshield:holder_wallet");
      } catch {
        // ignore
      }
    } catch {
      setError("Failed to clear linked wallet.");
    } finally {
      setLoading(false);
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void checkWallet(wallet);
  }

  async function copyMintAddress() {
    try {
      await navigator.clipboard.writeText(SHIELD_LAUNCH_MINT);
      setCopyState("copied");
      window.setTimeout(() => setCopyState(null), 2000);
    } catch {
      setCopyState("copyError");
    }
  }

  return (
    <main className="solshield-subpage min-h-screen bg-[#07090d] text-slate-100 px-4 py-8 sm:px-6">
      <div className="max-w-5xl mx-auto space-y-8">
        <header className="flex items-center justify-between gap-4">
          <Link
            href="/"
            className="inline-flex items-center gap-2.5 text-sm font-bold tracking-tight text-white"
          >
            <img src="/logo.png" width={30} height={30} alt="SolShield" />
            <span>SolShield®</span>
          </Link>
          <div className="flex items-center gap-3 text-xs">
            <Link
              href="/wallet-incident"
              className="text-slate-300 hover:text-emerald-300 transition"
            >
              {translate("Tx Autopsy")}
            </Link>
            <Link
              href="/agent-firewall"
              className="text-slate-300 hover:text-emerald-300 transition"
            ><WalletLabel value={"MCP & Firewall"} /></Link>
            <Link
              href="/"
              className="inline-flex items-center gap-1 text-slate-400 hover:text-white transition"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> {translate("Home")}
            </Link>
            <ThemeToggleButton />
          </div>
        </header>

        <section className="rounded-2xl border border-emerald-500/25 bg-[#0c1118] p-6 sm:p-8 space-y-5">
          <div className="space-y-2">
            <h1 className="text-3xl sm:text-4xl font-bold tracking-tight">
              {translate("$SHIELD Utility & Tier Verifier")}
            </h1>
            <p className="max-w-2xl text-sm leading-relaxed text-slate-300">{mintText.intro}</p>
          </div>

          <dl className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-white/10 bg-black/25 p-4">
              <dt className="text-xs text-slate-300">{mintText.total}</dt>
              <dd className="mt-2 font-mono font-semibold tabular-nums">{fmtNum(supply.currentSupply)}</dd>
            </div>
            <div className="rounded-xl border border-white/10 bg-black/25 p-4">
              <dt className="text-xs text-slate-300">{mintText.mintAuth}</dt>
              <dd className="mt-2 font-mono font-semibold text-emerald-300">
                {supply.mintAuthorityRevoked === null
                  ? "—"
                  : supply.mintAuthorityRevoked
                    ? mintText.revoked
                    : mintText.active}
              </dd>
            </div>
            <div className="rounded-xl border border-white/10 bg-black/25 p-4">
              <dt className="text-xs text-slate-300">{mintText.freezeAuth}</dt>
              <dd className="mt-2 font-mono font-semibold text-emerald-300">
                {supply.freezeAuthorityRevoked === null
                  ? "—"
                  : supply.freezeAuthorityRevoked
                    ? mintText.revoked
                    : mintText.active}
              </dd>
            </div>
          </dl>

          {/* Read-Only Wallet Verification Form */}
          <form onSubmit={onSubmit} className="flex flex-col sm:flex-row gap-2.5 pt-2">
            <input
              type="text"
              value={wallet}
              onChange={(e) => setWallet(e.target.value)}
              placeholder={translate("Paste your Solana wallet address (read-only — no signing required)...")}
              className="flex-1 rounded-xl border border-white/15 bg-black/45 px-4 py-3 text-sm font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-400"
            />
            <button
              type="submit"
              disabled={loading}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-sm px-5 py-3 transition disabled:opacity-60"
            >
              {loading ? (
                <LoaderCircle className="w-4 h-4 animate-spin" />
              ) : (
                <Search className="w-4 h-4" />
              )}
              {loading ? translate("Verifying On-Chain...") : translate("Verify $SHIELD Tier")}
            </button>
          </form>

          {error && (
            <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-xs text-red-200">
              <WalletLabel value={error} />
            </div>
          )}

          {result && (
            <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/5 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-mono text-emerald-300 uppercase">
                    {translate("Verified Live On-Chain Balance")}
                  </div>
                  <div className="text-2xl font-mono font-bold text-white mt-0.5">
                    {fmtNum(result.balanceUi)} $SHIELD
                  </div>
                </div>
                <div className="px-4 py-2 rounded-xl bg-emerald-500/20 border border-emerald-400/40 text-right">
                  <div className="text-[10px] font-mono uppercase text-emerald-200">
                    {translate("Active Tier")}
                  </div>
                  <div className="text-base font-bold text-emerald-300">
                    {result.tier.label} ({result.tier.id})
                  </div>
                </div>
              </div>

              {result.nextTier && (
                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs text-slate-300 font-mono">
                    <span><WalletLabel value={"Progress to"} />{" "}{result.nextTier.label} (
                      {fmtNum(result.nextTier.minTokens)} $SHIELD)
                    </span>
                    <span>{fmtNum(result.progressToNextTierPct)}%</span>
                  </div>
                  <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                    <div
                      className="h-full bg-emerald-400 transition-all"
                      style={{ width: `${result.progressToNextTierPct}%` }}
                    />
                  </div>
                  <p className="text-xs text-slate-400"><WalletLabel value={"Need"} />{" "}{fmtNum(result.tokensToNextTier)}{" "}<WalletLabel value={"more $SHIELD to unlock"} />{" "}
                    {result.nextTier.maxWatchedWallets}{" "}<WalletLabel value={"watchdog slots &"} />{" "}
                    {result.nextTier.apiRpm}{" "}<WalletLabel value={"req/min MCP quota."} /></p>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                <div className="rounded-lg bg-black/35 border border-white/10 p-3">
                  <div className="text-slate-400"><WalletLabel value={"Watched Wallets Quota"} /></div>
                  <div className="text-base font-mono font-bold text-white mt-0.5">
                    {result.tier.maxWatchedWallets}{" "}<WalletLabel value={"wallets"} /></div>
                </div>
                <div className="rounded-lg bg-black/35 border border-white/10 p-3">
                  <div className="text-slate-400">{translate("Proof-of-Ship Watchdog")}</div>
                  <div className="text-base font-mono font-bold text-white mt-0.5">
                    {result.tier.maxWatchedProjects}{" "}<WalletLabel value={"projects"} /></div>
                </div>
                <div className="rounded-lg bg-black/35 border border-white/10 p-3">
                  <div className="text-slate-400"><WalletLabel value={"MCP / API Quota"} /></div>
                  <div className="text-base font-mono font-bold text-white mt-0.5">
                    {result.tier.apiRpm}{" "}<WalletLabel value={"req/min"} /></div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                <div className="flex flex-wrap gap-2">
                  <Link
                    href="/wallets"
                    className="px-3 py-2 rounded-lg bg-white/10 hover:bg-white/15 font-semibold"
                  ><WalletLabel value={"Open Wallet Tracker ↗"} /></Link>
                  <Link
                    href="/watchdog"
                    className="px-3 py-2 rounded-lg bg-white/10 hover:bg-white/15 font-semibold"
                  ><WalletLabel value={"Open Proof-of-Ship Watchdog ↗"} /></Link>
                  <Link
                    href="/proofs#shadow-simulator"
                    className="px-3 py-2 rounded-lg bg-white/10 hover:bg-white/15 font-semibold"
                  ><WalletLabel value={"Lean 4 Shadow VM ↗"} /></Link>
                  <Link
                    href="/wallet-incident"
                    className="px-3 py-2 rounded-lg bg-white/10 hover:bg-white/15 font-semibold"
                  ><WalletLabel value={"EIP-7702 & Relay Autopsy ↗"} /></Link>
                </div>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void unlinkWallet()}
                  className="px-3 py-2 rounded-lg border border-white/15 bg-black/35 hover:bg-white/10 text-slate-300 font-mono text-[11px] cursor-pointer disabled:opacity-50"
                ><WalletLabel value={"Unlink Wallet"} /></button>
              </div>
              <p className="text-[11px] font-mono text-emerald-300/90"><WalletLabel value={"✓ Session cookie synced — your"} />{" "}{result.tier.label} ({result.tier.id}<WalletLabel value={") quotas are now automatically applied on /watchdog, /wallets, /proofs, and APIs. On Telegram, run"} />{" "}<code>/linkwallet {result.walletAddress ?? "<solana_wallet>"}</code>.
              </p>
            </div>
          )}
        </section>

        <section aria-labelledby="tier-heading" className="space-y-4">
          <h2 id="tier-heading" className="text-2xl font-bold">{mintText.tiers}</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {SHIELD_TIERS.map(tier => {
              const active = result?.tier.id === tier.id;
              return (
                <article key={tier.id} className={`rounded-xl border p-4 ${active ? "border-emerald-400 bg-emerald-500/10" : "border-white/10 bg-[#0c1118]"}`}>
                  <h3 className="flex items-center justify-between font-semibold">{tier.label}{active && <span className="text-xs text-emerald-300"><WalletLabel value="ACTIVE" /></span>}</h3>
                  <p className="mt-1 font-mono text-sm text-emerald-300">{tier.minTokens === 0 ? <WalletLabel value="0 $SHIELD (Free)" /> : `${fmtNum(tier.minTokens)}+ $SHIELD`}</p>
                  <dl className="mt-4 space-y-2 border-t border-white/10 pt-4 text-sm text-slate-300">
                    <div className="flex justify-between gap-2"><dt>{mintText.wallets}</dt><dd>{tier.maxWatchedWallets}</dd></div>
                    <div className="flex justify-between gap-2"><dt>{mintText.projects}</dt><dd>{tier.maxWatchedProjects}</dd></div>
                    <div className="flex justify-between gap-2"><dt>{mintText.rate}</dt><dd>{getShieldTierRateMultiplier(tier.id)}×</dd></div>
                  </dl>
                </article>
              );
            })}
          </div>
          <aside className="rounded-xl border border-white/10 p-4 text-sm text-slate-300">
            <Link href="/wallet-detox/monitor" className="inline-flex items-center gap-1 font-semibold text-emerald-300 hover:underline">Wallet Detox Monitor <ArrowUpRight size={14} /></Link>
            <p className="mt-1">{mintText.detox}</p>
          </aside>
        </section>

        <ShieldBurnPanel />

        {/* Subtle, low-profile CA reference (exclusively on /shield) */}
        <div
          id="shield-mint"
          className="rounded-xl border border-white/10 bg-black/25 px-4 py-3 flex flex-wrap items-center justify-between gap-2.5 text-xs text-slate-400"
        >
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="text-slate-500 shrink-0">{mintText.address}:</span>
            <code className="font-mono text-[11px] text-slate-300 select-all [overflow-wrap:anywhere]">
              {SHIELD_LAUNCH_MINT}
            </code>
            <button
              type="button"
              onClick={() => void copyMintAddress()}
              className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-white/[0.03] hover:bg-white/10 px-2 py-1 text-[11px] text-slate-300 transition cursor-pointer"
            >
              {copyState === "copied" ? (
                <Check aria-hidden="true" className="w-3 h-3 text-emerald-400" />
              ) : (
                <Copy aria-hidden="true" className="w-3 h-3" />
              )}
              <span>{copyState ? mintText[copyState] : mintText.copy}</span>
            </button>
          </div>
          <div className="flex items-center gap-3 text-[11px] text-slate-400">
            <a
              href={`https://bond.rip/t/${SHIELD_LAUNCH_MINT}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-0.5 hover:text-emerald-300 transition"
            >
              Bond <ArrowUpRight aria-hidden="true" className="w-3 h-3" />
            </a>
            <a
              href={`https://solscan.io/token/${SHIELD_LAUNCH_MINT}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-0.5 hover:text-emerald-300 transition"
            >
              Solscan <ArrowUpRight aria-hidden="true" className="w-3 h-3" />
            </a>
          </div>
        </div>

        <footer className="text-xs text-slate-500 flex items-center gap-2 pt-2">
          <ShieldCheck className="w-4 h-4 text-emerald-400" />
          <span><WalletLabel value={"Zero custody & zero lockup — tiers are verified strictly via read-only Solana mainnet RPC balance queries."} /></span>
        </footer>
      </div>
    </main>
  );
}
