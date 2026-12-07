import { displayUnits } from "../airdrop-effects";
import type { BuildCheckReport, SolanaSellReceipt } from "./types";

export function sellingEvidence(report: BuildCheckReport) {
  if (report.chain?.chainFamily !== "solana") return;
  return report.chain.deep?.selling;
}

export function saleAmount(receipt: SolanaSellReceipt, locale = "en-US"): string {
  const { amountRaw, decimals } = receipt;
  if (typeof amountRaw !== "string" || !/^\d{1,20}$/.test(amountRaw) ||
      !Number.isInteger(decimals) || decimals < 0 || decimals > 255) return "Amount unavailable";
  const [whole, fraction] = displayUnits(BigInt(amountRaw), decimals).split(".");
  const decimal = new Intl.NumberFormat(locale).formatToParts(1.1).find(part => part.type === "decimal")?.value ?? ".";
  return BigInt(whole).toLocaleString(locale) + (fraction ? decimal + fraction : "");
}

export function sellingCardRow(report: BuildCheckReport) {
  const selling = sellingEvidence(report);
  if (!selling?.venue) return;
  const latest = selling.receipts?.[0];
  if (latest) {
    const time = new Date(latest.blockTime * 1000);
    const amount = saleAmount(latest);
    return {
      detail: latest.wallet.slice(0, 5) + "…" + latest.wallet.slice(-4) + " · " + selling.venue +
        (Number.isFinite(time.getTime()) ? " · " + time.toISOString().slice(11, 16) + " UTC" : ""),
      value: amount.length <= 16 ? amount + " sold" : "Sale verified",
      color: "#F9B97A",
    };
  }
  return {
    detail: selling.venue + " · " + selling.inspected + " tx checked",
    value: selling.status === "sampled" ? "No sells verified" : "Data incomplete",
    color: "#A4AFC4",
  };
}
