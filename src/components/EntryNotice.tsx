"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { useSiteLanguage } from "./SiteLanguage";
import styles from "./entry-notice.module.css";

const storageKey = "solshield_research_notice_v2";
const legacyStorageKey = "solshield_research_notice_v1";
const publicPages = [
  { href: "/docs", label: "docs" },
  { href: "/methodology", label: "method" },
  { href: "/privacy", label: "privacy" },
] as const;

const notice = {
  en: { badge: "Research Notice", about: "About SolShield", docs: "Docs", method: "Methodology", privacy: "Privacy Policy", dismiss: "Got it",
    text: "SolShield provides non-custodial forensic and pre-sign simulation tools. Automated scores and simulations can miss risks. Always verify source receipts before signing." },
  id: { badge: "Catatan riset", about: "Tentang SolShield", docs: "Dokumentasi", method: "Metodologi", privacy: "Kebijakan privasi", dismiss: "Mengerti",
    text: "SolShield membantu kamu menelusuri transaksi dan mencoba simulasi sebelum menandatangani. Aset tetap kamu pegang sendiri. Skor otomatis dan simulasi bisa melewatkan risiko. Selalu periksa bukti transaksi asli sebelum menandatangani." },
  nl: { badge: "Over dit onderzoek", about: "Over SolShield", docs: "Documentatie", method: "Werkwijze", privacy: "Privacybeleid", dismiss: "Begrepen",
    text: "Met SolShield kun je transacties onderzoeken en vooraf simuleren. Je houdt je tegoeden zelf in beheer. Automatische scores en simulaties kunnen risico’s missen. Controleer altijd de oorspronkelijke transactiegegevens voordat je ondertekent." },
  fr: { badge: "À propos des analyses", about: "À propos de SolShield", docs: "Documentation", method: "Méthodologie", privacy: "Politique de confidentialité", dismiss: "Compris",
    text: "SolShield vous permet d’analyser les transactions et de les simuler avant de signer. Vous gardez le contrôle de vos fonds. Les scores et les simulations peuvent passer à côté de certains risques. Vérifiez toujours les transactions d’origine avant de signer." },
};

export default function EntryNotice() {
  const { lang } = useSiteLanguage();
  const t = notice[lang];
  const pathname = usePathname();
  const [dismissed, setDismissed] = useState(true);

  useEffect(() => {
    const cleanPath = pathname.replace(/\/$/, "");
    // The terminal shows its own notice under the chat, where it can't cover the message box.
    const hasOwnNotice = cleanPath === "/terminal" || publicPages.some((page) => page.href === cleanPath);
    if (hasOwnNotice) {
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
      aria-label={t.badge} lang={lang}
      className={styles.bar}
    >
      <div className={styles.inner}>
        <div className={styles.copy}>
          <span className={styles.badge}>{t.badge}</span>
          <p className={styles.text}>{t.text}</p>
        </div>

        <div className={styles.actions}>
          <nav aria-label={t.about} className={styles.links}>
            {publicPages.map((page) => (
              <a
                key={page.href}
                href={page.href}
                target="_blank"
                rel="noopener noreferrer"
              >
                {t[page.label]} <span aria-hidden="true">↗</span>
              </a>
            ))}
          </nav>
          <button
            type="button"
            onClick={acknowledge}
            className={styles.dismiss}
          >
            {t.dismiss}
          </button>
        </div>
      </div>
    </aside>
  );
}
