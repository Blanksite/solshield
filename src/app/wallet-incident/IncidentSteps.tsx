"use client";

import { Check, Minus } from "lucide-react";
import { useWalletCopy } from "./WalletText";
import styles from "./incident-steps.module.css";

const copy = {
  en: { title: "Wallet check progress", steps: ["Enter details", "Choose transaction", "See fund flow"], skipped: "Skipped" },
  id: { title: "Progres pemeriksaan wallet", steps: ["Isi detail", "Pilih transaksi", "Lihat alur dana"], skipped: "Dilewati" },
  nl: { title: "Voortgang van de walletcontrole", steps: ["Gegevens invoeren", "Transactie kiezen", "Geldstroom bekijken"], skipped: "Overgeslagen" },
  fr: { title: "Progression de la vérification du portefeuille", steps: ["Saisir les détails", "Choisir la transaction", "Suivre les fonds"], skipped: "Ignorée" },
};

export default function IncidentSteps({ step, direct }: { step: 1 | 2 | 3; direct: boolean }) {
  const { lang, t } = useWalletCopy();
  const labels = copy[lang];
  const currentStep = direct && step === 2 ? 3 : step;
  return (
    <ol role="list" aria-label={labels.title} className={styles.steps}>
      {labels.steps.map((label, index) => {
        const number = index + 1;
        const skipped = direct && number === 2;
        const complete = !skipped && number < currentStep;
        const current = !skipped && number === currentStep;
        return (
          <li key={number} className={styles.step} aria-current={current ? "step" : undefined}
            data-complete={complete || undefined} data-skipped={skipped || undefined}>
            <span className={styles.marker} aria-hidden="true">
              {skipped ? <Minus size={12} /> : complete ? <Check size={13} /> : number}
            </span>
            <span className={styles.label}>{label}</span>
            {skipped && <small className={styles.status}>{labels.skipped}</small>}
            {complete && <span className="sr-only">{t("Completed")}</span>}
          </li>
        );
      })}
    </ol>
  );
}
