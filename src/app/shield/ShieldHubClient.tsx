"use client";

import { useOptionalSiteLanguage } from "@/components/SiteLanguage";


import { WalletLabel } from "@/components/tools/WalletLabel";
import { useToolText } from "@/components/tools/ToolText";
import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowUpRight,
  Copy,
  LoaderCircle,
  Lock,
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

const unlockAt = "2027-03-23T17:00:00Z";

const mintCopy = {
  en: {
    title: "$SHIELD on Solana",
    address: "Contract address (mint)",
    copy: "Copy address",
    copied: "Address copied.",
    copyError: "Select the address to copy it manually.",
    intro: "Check the balance of the current $SHIELD mint in your wallet. Basic project and wallet checks are free.",
    locked: "Team token lock",
    unlock: "Scheduled unlock (UTC)",
    total: "Total token supply",
    contract: "View Streamflow contract",
    tiers: "Compare holder tiers",
    wallets: "Wallet Tracker slots",
    projects: "Watchdog projects",
    rate: "API rate multiplier",
    detox: "Wallet Detox Monitor supports up to 20 wallets and sends email reminders for active permissions. The planned holder threshold is 1,000,000 $SHIELD.",
  },
  id: {
    title: "$SHIELD di Solana",
    address: "Alamat kontrak (mint)",
    copy: "Salin alamat",
    copied: "Alamat disalin.",
    copyError: "Pilih teks alamat untuk menyalinnya secara manual.",
    intro: "Cek saldo mint $SHIELD saat ini di wallet kamu. Pemeriksaan dasar proyek dan wallet gratis.",
    locked: "Token tim yang dikunci",
    unlock: "Jadwal buka (UTC)",
    total: "Total suplai token",
    contract: "Lihat kontrak Streamflow",
    tiers: "Bandingkan tier holder",
    wallets: "Slot Wallet Tracker",
    projects: "Proyek Watchdog",
    rate: "Pengali batas API",
    detox: "Wallet Detox Monitor mendukung hingga 20 wallet dan mengirim pengingat email untuk izin aktif. Syarat saldo yang direncanakan adalah 1.000.000 $SHIELD.",
  },
  nl: {
    title: "$SHIELD op Solana",
    address: "Contractadres (mint)",
    copy: "Adres kopiëren",
    copied: "Adres gekopieerd.",
    copyError: "Selecteer het adres om het handmatig te kopiëren.",
    intro: "Controleer het saldo van de huidige $SHIELD-mint in je wallet. Basiscontroles voor projecten en wallets zijn gratis.",
    locked: "Tokenvergrendeling van het team",
    unlock: "Vrijgave gepland (UTC)",
    total: "Totale tokenvoorraad",
    contract: "Bekijk het Streamflow-contract",
    tiers: "Vergelijk houderniveaus",
    wallets: "Wallet Tracker-plaatsen",
    projects: "Watchdog-projecten",
    rate: "Factor voor API-limiet",
    detox: "Wallet Detox Monitor ondersteunt maximaal 20 wallets en mailt herinneringen voor actieve machtigingen. De geplande saldodrempel is 1.000.000 $SHIELD.",
  },
  fr: {
    title: "$SHIELD sur Solana",
    address: "Adresse du contrat (mint)",
    copy: "Copier l’adresse",
    copied: "Adresse copiée.",
    copyError: "Sélectionnez l’adresse pour la copier manuellement.",
    intro: "Consultez le solde du mint $SHIELD actuel dans votre portefeuille. Les vérifications de base des projets et des portefeuilles sont gratuites.",
    locked: "Jetons bloqués par l’équipe",
    unlock: "Déblocage prévu (UTC)",
    total: "Offre totale de jetons",
    contract: "Voir le contrat Streamflow",
    tiers: "Comparer les niveaux",
    wallets: "Places Wallet Tracker",
    projects: "Projets Watchdog",
    rate: "Multiplicateur de limite API",
    detox: "Wallet Detox Monitor suit jusqu’à 20 portefeuilles et envoie des rappels par e-mail pour les autorisations actives. Le seuil prévu est de 1 000 000 $SHIELD.",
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

  async function copyLaunchMint() {
    try {
      await navigator.clipboard.writeText(SHIELD_LAUNCH_MINT);
      setCopyState("copied");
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

        <section id="shield-mint" aria-labelledby="shield-mint-heading" className="rounded-2xl border border-white/15 bg-[#0c1118] p-5 sm:p-7 space-y-4">
          <h1 id="shield-mint-heading" className="text-2xl sm:text-3xl font-bold tracking-tight">{mintText.title}</h1>
          <div>
            <p className="mb-2 text-sm text-slate-300">{mintText.address}</p>
            <div className="flex flex-wrap items-center gap-3">
              <code className="max-w-full select-all rounded-lg border border-white/15 bg-black/25 px-3 py-3 text-sm [overflow-wrap:anywhere]">{SHIELD_LAUNCH_MINT}</code>
              <button type="button" onClick={copyLaunchMint} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-white/20 px-3 text-sm font-semibold hover:border-emerald-400/70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">
                <Copy aria-hidden="true" className="size-4" /> {mintText.copy}
              </button>
            </div>
            <p role="status" className="text-xs text-slate-300">{copyState && mintText[copyState]}</p>
          </div>
          <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm font-semibold text-emerald-300">
            <a href={`https://pump.fun/coin/${SHIELD_LAUNCH_MINT}`} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-1 hover:underline">Pump.fun <ArrowUpRight aria-hidden="true" className="size-4" /></a>
            <a href={`https://solscan.io/token/${SHIELD_LAUNCH_MINT}`} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-1 hover:underline">Solscan <ArrowUpRight aria-hidden="true" className="size-4" /></a>
          </div>
        </section>


        <section className="rounded-2xl border border-emerald-500/25 bg-[#0c1118] p-6 sm:p-8 space-y-5">
          <div className="space-y-2">
            <h2 className="text-3xl sm:text-4xl font-bold tracking-tight">
              {translate("$SHIELD Utility & Tier Verifier")}
            </h2>
            <p className="max-w-2xl text-sm leading-relaxed text-slate-300">{mintText.intro}</p>
          </div>

          <dl className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-emerald-400/30 bg-emerald-500/5 p-4">
              <dt className="flex items-center gap-2 text-xs text-emerald-200"><Lock size={14} />{mintText.locked}</dt>
              <dd className="mt-2 font-mono font-semibold tabular-nums">{(18_988_324.291340).toLocaleString(locale, { minimumFractionDigits: 6 })} $SHIELD</dd>
              <dd><a className="mt-3 inline-flex items-center gap-1 text-sm text-emerald-300 underline" href="https://app.streamflow.finance/contract/solana/mainnet/6eSiWeakW5JNhp1UqjtibwuYhCavQD3Bz29PKKsR7vTi" target="_blank" rel="noreferrer">{mintText.contract} <ArrowUpRight size={14} /></a></dd>
            </div>
            <div className="rounded-xl border border-white/10 bg-black/25 p-4">
              <dt className="text-xs text-slate-300">{mintText.unlock}</dt>
              <dd className="mt-2 font-mono font-semibold"><time dateTime={unlockAt}>{new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }).format(new Date(unlockAt))}</time></dd>
            </div>
            <div className="rounded-xl border border-white/10 bg-black/25 p-4">
              <dt className="text-xs text-slate-300">{mintText.total}</dt>
              <dd className="mt-2 font-mono font-semibold">{fmtNum(supply.currentSupply)}</dd>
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

        <footer className="text-xs text-slate-500 flex items-center gap-2 pt-2">
          <ShieldCheck className="w-4 h-4 text-emerald-400" />
          <span><WalletLabel value={"Zero custody & zero lockup — tiers are verified strictly via read-only Solana mainnet RPC balance queries."} /></span>
        </footer>
      </div>
    </main>
  );
}
