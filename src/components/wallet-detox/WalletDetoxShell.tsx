"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft, Bell, Eye, Search, ShieldCheck } from "lucide-react";
import { useSiteLanguage } from "@/components/SiteLanguage";
import ThemeToggleButton from "@/components/ThemeToggleButton";
import { monitorText } from "./DetoxMonitorCopy";
import styles from "./WalletDetoxShell.module.css";

export const DETOX_WATCHLIST = "/wallet-detox/monitor?tab=watchlist";
export const DETOX_REMINDERS = "/wallet-detox/monitor?tab=reminders";
export type DetoxSection = "approvals" | "watchlist" | "reminders";

const navigation = [
  { section: "approvals", href: "/wallet-detox", label: "approvalsTab", Icon: ShieldCheck },
  { section: "watchlist", href: DETOX_WATCHLIST, label: "watchlistTab", Icon: Eye },
  { section: "reminders", href: DETOX_REMINDERS, label: "remindersTab", Icon: Bell },
] as const;

export default function WalletDetoxShell({ section, action, onFind, children }: {
  section: DetoxSection;
  action?: ReactNode;
  onFind?: () => void;
  children: ReactNode;
}) {
  const { lang } = useSiteLanguage();
  const find = monitorText(lang, "findWallet");
  const search = <><Search aria-hidden="true" size={20} /><span>{find}</span></>;
  return <div className={`solshield-subpage ${styles.shell}`}>
    <header className={styles.header}>
      <Link href="/" className={styles.brand} aria-label="SolShield">
        <ArrowLeft aria-hidden="true" size={15} />
        <img src="/logo.png?v=2" width={36} height={36} alt="" />
        <strong>SolShield</strong>
      </Link>
      <span className={styles.product}>Wallet Detox</span>
      <div className={styles.headerActions}>{action}<ThemeToggleButton /></div>
    </header>
    <div className={styles.workspace}>
      <nav className={styles.navigation} aria-label="Wallet Detox">
        <div className={styles.tabs}>{navigation.map(({ section: key, href, label, Icon }) =>
          <Link key={key} href={href} aria-current={key === section ? "page" : undefined}>
            <Icon size={19} aria-hidden="true" /><span>{monitorText(lang, label)}</span>
          </Link>
        )}</div>
        {onFind ? <button type="button" className={styles.search} onClick={onFind} aria-label={find}>{search}</button>
          : <Link href="/wallet-detox#find-wallet" className={styles.search} aria-label={find}>{search}</Link>}
      </nav>
      <div className={styles.content}>{children}</div>
    </div>
  </div>;
}
