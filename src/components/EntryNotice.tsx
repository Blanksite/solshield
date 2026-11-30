"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import styles from "./entry-notice.module.css";

const storageKey = "solshield_research_notice_v2";
const legacyStorageKey = "solshield_research_notice_v1";
const publicPages = [
  { href: "/docs", label: "Docs" },
  { href: "/methodology", label: "Methodology" },
  { href: "/privacy", label: "Privacy Policy" },
] as const;

export default function EntryNotice() {
  const pathname = usePathname();
  const [dismissed, setDismissed] = useState(true);

  useEffect(() => {
    const cleanPath = pathname.replace(/\/$/, "");
    const isPublicDoc = publicPages.some((page) => page.href === cleanPath);
    if (isPublicDoc) {
      setDismissed(true);
      return;
    }
    try {
      const seen =
        window.localStorage.getItem(storageKey) === "1" ||
        window.localStorage.getItem(legacyStorageKey) === "1";
      setDismissed(seen);
    } catch {
      setDismissed(false);
    }
  }, [pathname]);

  function acknowledge() {
    try {
      window.localStorage.setItem(storageKey, "1");
      window.localStorage.setItem(legacyStorageKey, "1");
    } catch {
      // Storage can be disabled by browser settings.
    }
    setDismissed(true);
  }

  if (dismissed) return null;

  return (
    <aside
      role="region"
      aria-label="SolShield research notice"
      className={styles.bar}
    >
      <div className={styles.inner}>
        <div className={styles.copy}>
          <span className={styles.badge}>Research Notice</span>
          <p className={styles.text}>
            SolShield provides non-custodial forensic &amp; pre-sign simulation
            tools. Automated scores and simulations can miss risks — always
            verify source receipts before signing.
          </p>
        </div>

        <div className={styles.actions}>
          <nav aria-label="About SolShield" className={styles.links}>
            {publicPages.map((page) => (
              <a
                key={page.href}
                href={page.href}
                target="_blank"
                rel="noopener noreferrer"
              >
                {page.label} <span aria-hidden="true">↗</span>
              </a>
            ))}
          </nav>
          <button
            type="button"
            onClick={acknowledge}
            className={styles.dismiss}
          >
            Got it
          </button>
        </div>
      </div>
    </aside>
  );
}
