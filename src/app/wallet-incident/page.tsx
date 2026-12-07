import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, ChevronDown, Fingerprint } from "lucide-react";
import { EVM_CHAINS, findEvmChainKey, isValidEvmAddress } from "@/lib/evm-security";
import { validateSolanaMintAddress } from "@/lib/token-config";
import ThemeToggleButton from "@/components/ThemeToggleButton";
import Eip7702RelayAutopsyPanel from "./Eip7702RelayAutopsyPanel";
import { LanguageSelect } from "@/components/SiteLanguage";
import { WalletText } from "./WalletText";
import IncidentForm from "./IncidentForm";
import s from "./wallet-incident.module.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Wallet Incident Check | SolShield",
  description: "Look up a wallet, a transaction or a public X post. See what moved, which address received it, and the public record behind each transfer.",
  alternates: { canonical: "/wallet-incident" },
};

export default async function WalletIncidentPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const resolved = searchParams ? await searchParams : undefined;
  const rawTx = resolved?.tx ?? resolved?.hash;
  const rawNetwork = resolved?.network ?? resolved?.chain;
  const initialTx = typeof rawTx === "string" ? rawTx.trim() : "";
  const initialNetwork = typeof rawNetwork === "string" ? rawNetwork.trim() : "";
  const address = typeof resolved?.address === "string" ? resolved.address.trim() : "";
  const initialWallet = isValidEvmAddress(address)
    ? { address, network: findEvmChainKey(initialNetwork) ?? "" }
    : address && validateSolanaMintAddress(address) === address ? { address, network: "" } : undefined;
  const advancedChecks = (
    <details id="advanced-wallet-checks" className={s.advancedChecks} open={Boolean(initialTx) || undefined}>
      <summary>
        <span className={s.advancedIcon}><Fingerprint size={22} aria-hidden="true" /></span>
        <span><strong><WalletText message="Check wallet permissions or follow a transfer across networks" /></strong>
          <small><WalletText message="See who can act for a wallet, or look up a transaction on another chain." /></small></span>
        <ChevronDown className={s.disclosureArrow} size={20} aria-hidden="true" />
      </summary>
      <Eip7702RelayAutopsyPanel initialTx={initialTx} initialNetwork={initialNetwork} />
    </details>
  );
  return (
    <main className={`solshield-subpage ${s.page}`}>
      <div className={s.shell}>
        <header className={s.nav}>
          <Link href="/" className={s.brand}><img src="/logo.png" width="32" height="32" alt="" />SolShield</Link>
          <div className={s.navActions}>
            <Link href="/agents"><ArrowLeft size={15} aria-hidden="true" /> <WalletText message="Security agents" /></Link>
            <LanguageSelect />
            <ThemeToggleButton />
          </div>
        </header>
        <IncidentForm key={[initialTx, initialWallet?.address, initialWallet?.network].join(":")} initialWallet={initialTx ? undefined : initialWallet}
          networks={Object.values(EVM_CHAINS).map(chain => ({ key: chain.key, label: chain.shortName, explorer: chain.explorerUrl }))}
          beforeIntake={initialTx ? advancedChecks : undefined} />
        {!initialTx && advancedChecks}
      </div>
    </main>
  );
}
