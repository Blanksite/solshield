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
  const activeIndex = Math.max(
    0,
    navigation.findIndex((item) => item.section === section)
  );

  return (
    <div className={`solshield-subpage ${styles.shell}`}>
      <header className={styles.header}>
        <div className={styles.headerInner}>
          <Link href="/" className={styles.brand} aria-label="SolShield">
            <ArrowLeft aria-hidden="true" size={16} />
            <img src="/logo.png?v=2" width={32} height={32} alt="" />
            <strong className={styles.brandName}>SolShield</strong>
          </Link>
          <span className={styles.product}>Wallet Detox</span>
          <div className={styles.headerActions}>
            {action}
            {onFind ? (
              <button
                type="button"
                className={styles.iconAction}
                onClick={onFind}
                aria-label={find}
                title={find}
              >
                <Search aria-hidden="true" size={16} />
              </button>
            ) : (
              <Link
                href="/wallet-detox#find-wallet"
                className={styles.iconAction}
                aria-label={find}
                title={find}
              >
                <Search aria-hidden="true" size={16} />
              </Link>
            )}
            <ThemeToggleButton />
          </div>
        </div>
      </header>

      <div className={styles.workspace}>
        <nav className={styles.navigation} aria-label="Wallet Detox">
          <div
            className={styles.tabs}
            style={{ "--active-tab": activeIndex } as React.CSSProperties}
          >
            <span className={styles.tabGlider} aria-hidden="true" />
            {navigation.map(({ section: key, href, label, Icon }) => (
              <Link
                key={key}
                href={href}
                aria-current={key === section ? "page" : undefined}
              >
                <Icon size={16} aria-hidden="true" />
                <span>{monitorText(lang, label)}</span>
              </Link>
            ))}
          </div>
          {onFind ? (
            <button type="button" className={styles.desktopSearch} onClick={onFind}>
              <Search aria-hidden="true" size={16} />
              <span>{find}</span>
            </button>
          ) : (
            <Link href="/wallet-detox#find-wallet" className={styles.desktopSearch}>
              <Search aria-hidden="true" size={16} />
              <span>{find}</span>
            </Link>
          )}
        </nav>

        <div className={styles.content}>{children}</div>
      </div>
    </div>
  );
}
