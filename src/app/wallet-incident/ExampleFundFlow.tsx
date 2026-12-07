"use client";

import { useWalletCopy } from "./WalletText";
import FundFlow from "./FundFlow";
import sample from "./flow-example.json";
import type { FlowEvent } from "@/lib/incident-flow-graph";
import TransferReader from "./TransferReader";
import s from "./wallet-incident.module.css";

const events: FlowEvent[] = sample.events.map(e => ({
  ...e, transfer: { ...e.transfer, asset: "token", authorityType: "unknown" },
}));
const root = events.find(e => e.signature === sample.signature)!;
const report = {
  network: "solana" as const, networkLabel: "Solana mainnet", explorerBase: "https://explorer.solana.com",
  nativeSymbol: "SOL", wallet: null, signature: root.signature, slot: root.slot, time: root.time,
};

// A second saved receipt shows the receiving account sending this token later.
const nextReceipt = events.find(event =>
  event.signature === "5gSGhEE7RhF1F1eGP3EDVoBBLMiMbvndzFm6RWY2bD3LGV7BxZMzrom7FYj1WUc8XF8Vui9QZYf5KbQU4JZPi6Hq" &&
  event.transfer.source === root.transfer.destination && event.transfer.mint === root.transfer.mint
);
export default function ExampleFundFlow() {
  const { t } = useWalletCopy();
  const steps = (nextReceipt ? [root, nextReceipt] : [root]).map((event, index) => {
    return {
      key: event.signature + "/" + event.transfer.instruction,
      signature: event.signature, time: event.time, transfer: { ...event.transfer, unit: "STKFST" },
      perspective: t(index === 0 ? "First recorded step" : "The earlier recipient is now the sender"),
    };
  });
  return <section className={s.walkthrough} aria-labelledby="guided-trace-title">
    <p className={s.sectionLabel}>{t("Guided example · Saved Solana records")}</p>
    <h2 id="guided-trace-title" tabIndex={-1}>{t("Follow a token transfer")}</h2>
    <p className={s.walkthroughIntro}>{steps.length > 1
      ? t("Start with the receiving address. Choose Next to see that same address send tokens in a later transaction.")
      : t("Compare the sending and receiving addresses, then open the original transaction.")}</p>
    <TransferReader title={t("The transfer trail")} items={steps} report={report} />
    <details className={s.walkthroughMap}><summary>{t("Explore the full map")}</summary>
      <FundFlow report={report} transfers={[]} example={events} />
    </details>
  </section>;
}
