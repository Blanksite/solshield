"use client";

import { useOptionalSiteLanguage } from "@/components/SiteLanguage";
import { Transaction } from "@solana/web3.js";
import {
  ArrowUpRight,
  CheckCircle2,
  Flame,
  LoaderCircle,
  ShieldAlert,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import {
  analyzeBase64Transaction,
  base64ToUint8Array,
  type DeterministicSimulationReport,
} from "@/lib/solana-parser";
import { formatShortAddress, SHIELD_LAUNCH_MINT } from "@/lib/token-config";

interface SolanaBrowserProvider {
  isPhantom?: boolean;
  isSolflare?: boolean;
  publicKey?: { toBase58?: () => string; toString: () => string } | null;
  connect?: () => Promise<{ publicKey?: { toBase58?: () => string; toString: () => string } }>;
  disconnect?: () => Promise<void>;
  signAndSendTransaction?: (
    tx: Transaction
  ) => Promise<{ signature: string } | string>;
}

interface BurnBalancePayload {
  ok: boolean;
  owner: string;
  mint: string;
  decimals: number;
  tokenProgram: "token-2022" | "spl-token";
  tokenProgramId: string;
  tokenAccount: string;
  balanceRaw: string;
  balanceUi: string;
  rpcOk: boolean;
  error?: string;
}

interface PreparedBurnState {
  owner: string;
  mint: string;
  decimals: number;
  tokenProgram: "token-2022" | "spl-token";
  tokenProgramId: string;
  tokenAccount: string;
  amountRaw: string;
  amountUi: string;
  recentBlockhash: string;
  transactionBase64: string;
  preflight: DeterministicSimulationReport;
}

const burnCopy = {
  en: {
    badge: "TOKEN-2022 SAFE INCINERATOR",
    title: "Safe $SHIELD Token-2022 Burn",
    subtitle:
      "Burn unwanted or excess Token-2022 $SHIELD (5eNT...pump) directly from your own wallet using a single audited BurnChecked instruction — helpful when third-party incinerators hide newer Token-2022 mints.",
    connectWallet: "Connect Phantom / Wallet",
    disconnectWallet: "Disconnect",
    checkBalance: "Check Balance",
    walletPlaceholder: "Connect Phantom or paste a Solana wallet address...",
    noWalletDetected:
      "No Solana browser wallet detected. Install or unlock Phantom / Solflare, or paste a wallet address to inspect an unsigned burn transaction.",
    walletBalanceLabel: "Available $SHIELD Balance",
    ataLabel: "Token-2022 ATA",
    programLabel: "Program",
    amountLabel: "Amount to Burn ($SHIELD)",
    amountPlaceholder: "e.g. 1000 or 3130000",
    buildBtn: "Pre-Flight Verify Burn",
    buildingBtn: "Building & Inspecting...",
    signBtn: "Sign & Burn Permanently",
    signingBtn: "Awaiting Wallet Signature...",
    irreversibleNote:
      "Irreversible on-chain burn: burned $SHIELD tokens are permanently destroyed from supply. Your SOL ATA rent and other wallet assets remain untouched.",
    preflightHeading: "SolShield Pre-Flight Firewall Verdict",
    verdictSafe: "SAFE · 0 THREATS",
    instructionLabel: "Decoded Instruction",
    burningAmountLabel: "Burn Amount",
    signMatchHint:
      "Connect the matching owner wallet above to sign directly with Phantom or Solflare.",
    submittedLabel: "Burn Transaction Submitted",
    statusConfirming: "Confirming on Solana mainnet...",
    statusConfirmed: "Confirmed on-chain (tokens permanently burned)",
    statusFailed: "Transaction failed on-chain",
    viewSolscan: "View on Solscan",
    zeroBalanceHint: "Connected wallet currently holds 0 Token-2022 $SHIELD.",
    connectCanceled: "Wallet connection was cancelled or rejected.",
    signCanceled: "Wallet signature was cancelled or rejected.",
  },
  id: {
    badge: "INCINERATOR AMAN TOKEN-2022",
    title: "Bakar Aman $SHIELD Token-2022",
    subtitle:
      "Bakar token $SHIELD Token-2022 (5eNT...pump) langsung dari dompet Anda memakai satu instruksi BurnChecked teraudit — solusi saat incinerator pihak ketiga menyembunyikan token Token-2022.",
    connectWallet: "Hubungkan Phantom / Wallet",
    disconnectWallet: "Putuskan",
    checkBalance: "Cek Saldo",
    walletPlaceholder: "Hubungkan Phantom atau tempel alamat wallet Solana...",
    noWalletDetected:
      "Ekstensi wallet Solana tidak terdeteksi. Buka Phantom / Solflare, atau tempel alamat wallet untuk memeriksa transaksi burn tanpa tanda tangan.",
    walletBalanceLabel: "Saldo $SHIELD Tersedia",
    ataLabel: "ATA Token-2022",
    programLabel: "Program",
    amountLabel: "Jumlah yang Dibakar ($SHIELD)",
    amountPlaceholder: "mis. 1000 atau 3130000",
    buildBtn: "Verifikasi Pre-Flight Burn",
    buildingBtn: "Menyusun & Memeriksa...",
    signBtn: "Tanda Tangani & Bakar Permanen",
    signingBtn: "Menunggu Konfirmasi Wallet...",
    irreversibleNote:
      "Aksi permanen on-chain: token $SHIELD yang dibakar langsung musnah dari suplai selamanya. Sewa akun SOL dan aset lain tetap aman.",
    preflightHeading: "Hasil Inspeksi Firewall Pre-Flight SolShield",
    verdictSafe: "AMAN · 0 ANCAMAN",
    instructionLabel: "Instruksi Terdekode",
    burningAmountLabel: "Jumlah Dibakar",
    signMatchHint:
      "Hubungkan dompet pemilik yang sama di atas untuk menandatangani langsung di Phantom / Solflare.",
    submittedLabel: "Transaksi Burn Terkirim",
    statusConfirming: "Mengonfirmasi di mainnet Solana...",
    statusConfirmed: "Terkonfirmasi on-chain (token berhasil dibakar permanen)",
    statusFailed: "Transaksi gagal on-chain",
    viewSolscan: "Lihat di Solscan",
    zeroBalanceHint: "Saldo $SHIELD Token-2022 pada dompet ini saat ini 0.",
    connectCanceled: "Koneksi dompet dibatalkan.",
    signCanceled: "Penandatanganan di dompet dibatalkan atau ditolak.",
  },
  nl: {
    badge: "VEILIGE TOKEN-2022 VERBRANDER",
    title: "Veilig $SHIELD Token-2022 verbranden",
    subtitle:
      "Verbrand $SHIELD (Token-2022, 5eNT...pump) rechtstreeks vanuit je eigen wallet met één gecontroleerde BurnChecked-instructie — ideaal als externe incinerators Token-2022 verbergen.",
    connectWallet: "Phantom / Wallet verbinden",
    disconnectWallet: "Ontkoppelen",
    checkBalance: "Saldo controleren",
    walletPlaceholder: "Verbind Phantom of plak een Solana-adres...",
    noWalletDetected:
      "Geen Solana-browserwallet gevonden. Open Phantom / Solflare of plak een walletadres om een ongetekende transactie te inspecteren.",
    walletBalanceLabel: "Beschikbaar $SHIELD-saldo",
    ataLabel: "Token-2022 ATA",
    programLabel: "Programma",
    amountLabel: "Te verbranden aantal ($SHIELD)",
    amountPlaceholder: "bijv. 1000 of 3130000",
    buildBtn: "Pre-flight controle uitvoeren",
    buildingBtn: "Transactie controleren...",
    signBtn: "Ondertekenen & definitief verbranden",
    signingBtn: "Wachten op wallet-handtekening...",
    irreversibleNote:
      "Onomkeerbaar on-chain: verbrande $SHIELD-tokens verdwijnen permanent uit het aanbod.",
    preflightHeading: "SolShield Pre-Flight Firewall-oordeel",
    verdictSafe: "VEILIG · 0 DREIGINGEN",
    instructionLabel: "Gedecodeerde instructie",
    burningAmountLabel: "Aantal verbrand",
    signMatchHint:
      "Verbind hierboven de bijbehorende eigenaarswallet om direct te ondertekenen.",
    submittedLabel: "Verbrandingstransactie verzonden",
    statusConfirming: "Bevestigen op Solana mainnet...",
    statusConfirmed: "Bevestigd on-chain (tokens definitief verbrand)",
    statusFailed: "Transactie mislukt on-chain",
    viewSolscan: "Bekijk op Solscan",
    zeroBalanceHint: "Deze wallet bevat momenteel 0 Token-2022 $SHIELD.",
    connectCanceled: "Walletverbinding geannuleerd.",
    signCanceled: "Ondertekening in wallet geannuleerd of geweigerd.",
  },
  fr: {
    badge: "INCINÉRATEUR SÉCURISÉ TOKEN-2022",
    title: "Brûler $SHIELD Token-2022 en sécurité",
    subtitle:
      "Brûlez vos jetons $SHIELD Token-2022 (5eNT...pump) directement depuis votre wallet avec une seule instruction BurnChecked auditée.",
    connectWallet: "Connecter Phantom / Wallet",
    disconnectWallet: "Déconnecter",
    checkBalance: "Vérifier le solde",
    walletPlaceholder: "Connectez Phantom ou collez une adresse Solana...",
    noWalletDetected:
      "Aucun wallet Solana détecté dans le navigateur. Ouvrez Phantom / Solflare ou collez une adresse pour inspecter la transaction.",
    walletBalanceLabel: "Solde $SHIELD disponible",
    ataLabel: "ATA Token-2022",
    programLabel: "Programme",
    amountLabel: "Montant à brûler ($SHIELD)",
    amountPlaceholder: "ex. 1000 ou 3130000",
    buildBtn: "Vérification Pre-Flight",
    buildingBtn: "Construction & inspection...",
    signBtn: "Signer et brûler définitivement",
    signingBtn: "En attente de signature...",
    irreversibleNote:
      "Action irréversible on-chain : les jetons $SHIELD brûlés sont détruits de façon permanente.",
    preflightHeading: "Verdict du pare-feu SolShield Pre-Flight",
    verdictSafe: "SÛR · 0 MENACE",
    instructionLabel: "Instruction décodée",
    burningAmountLabel: "Montant brûlé",
    signMatchHint:
      "Connectez le wallet propriétaire ci-dessus pour signer directement avec Phantom ou Solflare.",
    submittedLabel: "Transaction de burn envoyée",
    statusConfirming: "Confirmation sur Solana mainnet...",
    statusConfirmed: "Confirmée on-chain (jetons brûlés définitivement)",
    statusFailed: "La transaction a échoué on-chain",
    viewSolscan: "Voir sur Solscan",
    zeroBalanceHint: "Ce wallet détient actuellement 0 $SHIELD Token-2022.",
    connectCanceled: "Connexion au wallet annulée.",
    signCanceled: "Signature annulée ou refusée dans le wallet.",
  },
} as const;

function getBrowserProvider(): SolanaBrowserProvider | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    phantom?: { solana?: SolanaBrowserProvider };
    solana?: SolanaBrowserProvider;
    solflare?: SolanaBrowserProvider;
  };
  return win.phantom?.solana || win.solana || win.solflare || null;
}

function formatScaledPercent(rawStr: string, decimals: number, pct: number): string {
  try {
    const raw = BigInt(rawStr);
    const scaled = pct === 100 ? raw : (raw * BigInt(pct)) / 100n;
    if (scaled <= 0n) return "";
    if (decimals === 0) return scaled.toString();
    const base = 10n ** BigInt(decimals);
    const whole = scaled / base;
    const frac = scaled % base;
    if (frac === 0n) return whole.toString();
    return `${whole.toString()}.${frac.toString().padStart(decimals, "0").replace(/0+$/, "")}`;
  } catch {
    return "";
  }
}

export default function ShieldBurnPanel({
  onBurnConfirmed,
}: {
  onBurnConfirmed?: () => void;
}) {
  const locale = useOptionalSiteLanguage()?.lang ?? "en";
  const t = burnCopy[locale];

  const [walletInput, setWalletInput] = useState("");
  const [connectedWallet, setConnectedWallet] = useState<string | null>(null);
  const [balanceInfo, setBalanceInfo] = useState<BurnBalancePayload | null>(null);
  const [amountUi, setAmountUi] = useState("");
  const [loadingBalance, setLoadingBalance] = useState(false);
  const [buildingTx, setBuildingTx] = useState(false);
  const [signingTx, setSigningTx] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [prepared, setPrepared] = useState<PreparedBurnState | null>(null);
  const [txSignature, setTxSignature] = useState<string | null>(null);
  const [txStatus, setTxStatus] = useState<"confirming" | "confirmed" | "failed" | null>(null);

  useEffect(() => {
    const provider = getBrowserProvider();
    const alreadyConnected = provider?.publicKey?.toBase58?.();
    if (alreadyConnected) {
      setConnectedWallet(alreadyConnected);
      setWalletInput(alreadyConnected);
      void loadBalance(alreadyConnected);
    }
  }, []);

  useEffect(() => {
    if (!txSignature || txStatus !== "confirming") return;
    const controller = new AbortController();
    const deadline = Date.now() + 75_000;
    let timer: number | undefined;

    async function poll() {
      if (!txSignature) return;
      try {
        const res = await fetch(
          `/api/wallet-detox/revoke?network=sol:mainnet&tx=${encodeURIComponent(txSignature)}`,
          { cache: "no-store", signal: controller.signal }
        );
        if (res.ok) {
          const data = (await res.json()) as {
            receipts?: Array<{ hash: string; status: string }>;
          };
          const found = data.receipts?.find((r) => r.hash === txSignature);
          if (found?.status === "confirmed") {
            setTxStatus("confirmed");
            if (walletInput.trim()) void loadBalance(walletInput.trim());
            onBurnConfirmed?.();
            return;
          }
          if (found?.status === "failed") {
            setTxStatus("failed");
            return;
          }
        }
      } catch {
        // continue polling until deadline
      }
      if (!controller.signal.aborted && Date.now() < deadline) {
        timer = window.setTimeout(poll, 4_000);
      }
    }

    void poll();
    return () => {
      controller.abort();
      if (timer) window.clearTimeout(timer);
    };
  }, [txSignature, txStatus]);

  async function loadBalance(owner: string) {
    const target = owner.trim();
    if (!target) return;
    setLoadingBalance(true);
    setErrorMsg(null);
    try {
      const res = await fetch(
        `/api/shield-burn?owner=${encodeURIComponent(target)}`,
        { cache: "no-store" }
      );
      const data = (await res.json()) as BurnBalancePayload;
      if (!res.ok || !data.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      setBalanceInfo(data);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to load wallet balance.");
    } finally {
      setLoadingBalance(false);
    }
  }

  async function handleConnectWallet() {
    const provider = getBrowserProvider();
    if (!provider?.connect) {
      setErrorMsg(t.noWalletDetected);
      return;
    }
    setErrorMsg(null);
    try {
      const res = await provider.connect();
      const pubkey =
        res?.publicKey?.toBase58?.() ||
        res?.publicKey?.toString?.() ||
        provider.publicKey?.toBase58?.() ||
        "";
      if (!pubkey) throw new Error(t.connectCanceled);
      setConnectedWallet(pubkey);
      setWalletInput(pubkey);
      setPrepared(null);
      await loadBalance(pubkey);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t.connectCanceled);
    }
  }

  async function handleDisconnectWallet() {
    try {
      await getBrowserProvider()?.disconnect?.();
    } catch {
      // ignore disconnect cleanup errors
    }
    setConnectedWallet(null);
    setPrepared(null);
  }

  async function handleBuildPreflight(e: FormEvent) {
    e.preventDefault();
    const owner = walletInput.trim();
    if (!owner) {
      setErrorMsg(t.walletPlaceholder);
      return;
    }
    setBuildingTx(true);
    setErrorMsg(null);
    setPrepared(null);
    setTxSignature(null);
    setTxStatus(null);
    try {
      const res = await fetch("/api/shield-burn", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          owner,
          amountUi: amountUi.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }

      // Independent client-side pre-flight check before exposing signature button.
      const clientAudit = analyzeBase64Transaction(data.transactionBase64);
      if (
        clientAudit.deterministicClassification !== "SAFE" ||
        clientAudit.threatFlags.length > 0 ||
        clientAudit.instructions.length !== 1 ||
        !clientAudit.instructions[0]?.instructionName.endsWith("BurnChecked")
      ) {
        throw new Error("Client pre-flight firewall blocked unexpected transaction layout.");
      }

      setPrepared({
        owner: data.owner,
        mint: data.mint,
        decimals: data.decimals,
        tokenProgram: data.tokenProgram,
        tokenProgramId: data.tokenProgramId,
        tokenAccount: data.tokenAccount,
        amountRaw: data.amountRaw,
        amountUi: data.amountUi,
        recentBlockhash: data.recentBlockhash,
        transactionBase64: data.transactionBase64,
        preflight: clientAudit,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to construct burn transaction.");
    } finally {
      setBuildingTx(false);
    }
  }

  async function handleSignAndBurn() {
    if (!prepared) return;
    const provider = getBrowserProvider();
    if (!provider?.signAndSendTransaction) {
      setErrorMsg(t.noWalletDetected);
      return;
    }
    setSigningTx(true);
    setErrorMsg(null);
    try {
      const tx = Transaction.from(base64ToUint8Array(prepared.transactionBase64));
      const sent = await provider.signAndSendTransaction(tx);
      const sig = typeof sent === "string" ? sent : sent?.signature;
      if (!sig) throw new Error(t.signCanceled);
      setTxSignature(sig);
      setTxStatus("confirming");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t.signCanceled);
    } finally {
      setSigningTx(false);
    }
  }

  const canSignDirectly = Boolean(
    prepared &&
      connectedWallet &&
      connectedWallet === prepared.owner &&
      getBrowserProvider()?.signAndSendTransaction
  );

  return (
    <section
      id="shield-burn"
      aria-labelledby="shield-burn-heading"
      className="rounded-2xl border border-orange-500/30 bg-[#0c1118] p-5 sm:p-7 space-y-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1.5 max-w-2xl">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-orange-500/15 border border-orange-500/35 text-[11px] font-mono font-semibold text-orange-300 uppercase tracking-wider">
            <Flame className="w-3.5 h-3.5" /> {t.badge}
          </span>
          <h2 id="shield-burn-heading" className="text-2xl font-bold tracking-tight text-white">
            {t.title}
          </h2>
          <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">{t.subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {connectedWallet ? (
            <>
              <span className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-500/15 border border-emerald-500/35 text-xs font-mono text-emerald-300">
                <Wallet className="w-3.5 h-3.5" />
                {formatShortAddress(connectedWallet)}
              </span>
              <button
                type="button"
                onClick={() => void handleDisconnectWallet()}
                className="px-3 py-2 rounded-lg border border-white/15 bg-black/30 hover:bg-white/10 text-xs font-mono text-slate-300 cursor-pointer"
              >
                {t.disconnectWallet}
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => void handleConnectWallet()}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-400 text-slate-950 font-bold text-xs sm:text-sm cursor-pointer transition"
            >
              <Wallet className="w-4 h-4" />
              {t.connectWallet}
            </button>
          )}
        </div>
      </div>

      {/* Wallet + Balance lookup row */}
      <div className="flex flex-col sm:flex-row gap-2.5">
        <input
          type="text"
          value={walletInput}
          onChange={(e) => {
            setWalletInput(e.target.value);
            setPrepared(null);
          }}
          placeholder={t.walletPlaceholder}
          className="flex-1 rounded-xl border border-white/15 bg-black/45 px-4 py-3 text-sm font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-orange-400"
        />
        <button
          type="button"
          disabled={loadingBalance || !walletInput.trim()}
          onClick={() => void loadBalance(walletInput)}
          className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/20 bg-white/[0.06] hover:bg-white/10 text-sm font-semibold text-white px-4 py-3 transition cursor-pointer disabled:opacity-50"
        >
          {loadingBalance && <LoaderCircle className="w-4 h-4 animate-spin" />}
          {t.checkBalance}
        </button>
      </div>

      {balanceInfo && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div className="rounded-xl bg-black/35 border border-white/10 p-3.5">
            <div className="text-[11px] font-mono text-slate-400 uppercase">
              {t.walletBalanceLabel}
            </div>
            <div className="text-base font-mono font-bold text-white mt-1">
              {balanceInfo.balanceUi} $SHIELD
            </div>
            {balanceInfo.balanceRaw === "0" && (
              <div className="text-[11px] text-amber-300 mt-1">{t.zeroBalanceHint}</div>
            )}
          </div>
          <div className="rounded-xl bg-black/35 border border-white/10 p-3.5">
            <div className="text-[11px] font-mono text-slate-400 uppercase">{t.programLabel}</div>
            <div className="text-sm font-mono font-semibold text-emerald-300 mt-1">
              Token-2022 ({formatShortAddress(balanceInfo.tokenProgramId)})
            </div>
          </div>
          <div className="rounded-xl bg-black/35 border border-white/10 p-3.5">
            <div className="text-[11px] font-mono text-slate-400 uppercase">{t.ataLabel}</div>
            <div className="text-sm font-mono text-slate-200 mt-1 break-all">
              {formatShortAddress(balanceInfo.tokenAccount)}
            </div>
          </div>
        </div>
      )}

      {/* Amount + quick percentage presets */}
      <form onSubmit={handleBuildPreflight} className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label htmlFor="shield-burn-amount" className="text-xs font-mono text-slate-300">
            {t.amountLabel} · <span className="text-slate-400">{formatShortAddress(SHIELD_LAUNCH_MINT)}</span>
          </label>
          {balanceInfo && BigInt(balanceInfo.balanceRaw || "0") > 0n && (
            <div className="flex items-center gap-1.5 text-[11px] font-mono">
              {[10, 25, 50, 100].map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => {
                    const nextVal = formatScaledPercent(
                      balanceInfo.balanceRaw,
                      balanceInfo.decimals,
                      pct
                    );
                    if (nextVal) {
                      setAmountUi(nextVal);
                      setPrepared(null);
                    }
                  }}
                  className="px-2.5 py-1 rounded-md border border-orange-500/30 bg-orange-500/10 hover:bg-orange-500/20 text-orange-200 cursor-pointer"
                >
                  {pct === 100 ? "MAX" : `${pct}%`}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            id="shield-burn-amount"
            type="text"
            inputMode="decimal"
            value={amountUi}
            onChange={(e) => {
              setAmountUi(e.target.value);
              setPrepared(null);
            }}
            placeholder={t.amountPlaceholder}
            className="flex-1 rounded-xl border border-white/15 bg-black/45 px-4 py-3 text-sm font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-orange-400"
          />
          <button
            type="submit"
            disabled={buildingTx || !walletInput.trim() || !amountUi.trim()}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-white text-slate-950 hover:bg-slate-200 font-bold text-sm px-5 py-3 transition cursor-pointer disabled:opacity-50"
          >
            {buildingTx ? (
              <LoaderCircle className="w-4 h-4 animate-spin" />
            ) : (
              <ShieldCheck className="w-4 h-4" />
            )}
            {buildingTx ? t.buildingBtn : t.buildBtn}
          </button>
        </div>
      </form>

      <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200 flex items-start gap-2.5">
        <ShieldAlert className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
        <span>{t.irreversibleNote}</span>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-xs text-red-200">
          {errorMsg}
        </div>
      )}

      {prepared && (
        <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/[0.07] p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-mono font-semibold text-white uppercase">
              {t.preflightHeading}
            </div>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/20 border border-emerald-500/40 text-[11px] font-mono font-bold text-emerald-300">
              <CheckCircle2 className="w-3.5 h-3.5" />
              {t.verdictSafe} · {prepared.preflight.deterministicRiskScore}/100
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs font-mono">
            <div className="rounded-lg bg-black/40 border border-white/10 p-3">
              <div className="text-slate-400">{t.instructionLabel}</div>
              <div className="text-emerald-300 font-semibold mt-0.5">
                {prepared.preflight.instructions[0]?.instructionName}
              </div>
            </div>
            <div className="rounded-lg bg-black/40 border border-white/10 p-3">
              <div className="text-slate-400">{t.burningAmountLabel}</div>
              <div className="text-white font-semibold mt-0.5">
                -{prepared.amountUi} $SHIELD
              </div>
            </div>
            <div className="rounded-lg bg-black/40 border border-white/10 p-3">
              <div className="text-slate-400">{t.ataLabel}</div>
              <div className="text-slate-200 mt-0.5">
                {formatShortAddress(prepared.tokenAccount)}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            {canSignDirectly ? (
              <button
                type="button"
                disabled={signingTx}
                onClick={() => void handleSignAndBurn()}
                className="inline-flex items-center gap-2 rounded-xl bg-orange-500 hover:bg-orange-400 text-slate-950 font-bold text-sm px-5 py-3 transition cursor-pointer disabled:opacity-60"
              >
                {signingTx ? (
                  <LoaderCircle className="w-4 h-4 animate-spin" />
                ) : (
                  <Flame className="w-4 h-4" />
                )}
                {signingTx ? t.signingBtn : t.signBtn}
              </button>
            ) : (
              <span className="text-xs text-slate-300">{t.signMatchHint}</span>
            )}
          </div>
        </div>
      )}

      {txSignature && (
        <div className="rounded-xl border border-emerald-500/35 bg-black/40 p-4 space-y-2 text-xs">
          <div className="font-mono font-semibold text-emerald-300">{t.submittedLabel}</div>
          <div className="text-slate-300">
            {txStatus === "confirmed"
              ? t.statusConfirmed
              : txStatus === "failed"
                ? t.statusFailed
                : t.statusConfirming}
          </div>
          <a
            href={`https://solscan.io/tx/${txSignature}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 font-mono text-emerald-300 hover:underline"
          >
            {t.viewSolscan}: {formatShortAddress(txSignature)}
            <ArrowUpRight className="w-3.5 h-3.5" />
          </a>
        </div>
      )}
    </section>
  );
}
