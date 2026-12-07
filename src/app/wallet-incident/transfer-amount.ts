import type { SiteLanguage } from "../../lib/site-language";
import type { IncidentTransfer } from "../../lib/wallet-incident";
import { walletText } from "./wallet-copy";

function localizedQuantity(amount: string, lang: SiteLanguage) {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(amount);
  if (!match) return amount;
  const format = new Intl.NumberFormat(lang);
  const whole = format.format(BigInt(match[1]));
  if (!match[2]) return whole;
  const decimal = format.formatToParts(1.1).find(part => part.type === "decimal")!.value;
  return whole + decimal + match[2];
}

export function transferAmountView(transfer: IncidentTransfer, nativeSymbol: string, lang: SiteLanguage) {
  const text = (key: string) => walletText(lang, key);
  const rawUnits = transfer.unit === "base units" && transfer.tokenMetadataBlock !== "receipt";
  const estimated = rawUnits && transfer.tokenMetadataBlock === "latest" && transfer.currentTokenAmount != null;
  const amount = estimated ? transfer.currentTokenAmount : transfer.amount;
  const unit = transfer.tokenSymbol || (rawUnits ? undefined : transfer.unit);
  const asset = unit && unit !== "tokens" ? unit : transfer.asset === "token" ? text("tokens") : nativeSymbol;
  let headline: string;
  if (transfer.tokenId !== undefined) headline = "NFT #" + transfer.tokenId;
  else if (rawUnits && !estimated) headline = text("Token amount unavailable");
  else if (amount == null) headline = text("Amount unavailable");
  else headline = (estimated ? "≈ " : "") + localizedQuantity(amount, lang) + " " + asset;

  let labelSource: string | undefined;
  if (transfer.tokenLabelSource === "registry") labelSource = text("Listed for this contract");
  if (transfer.tokenLabelSource === "contract") {
    labelSource = text(transfer.tokenLabelBlock === "latest" ? "Current contract label" : "Contract-reported label");
  }
  return {
    headline, labelSource,
    estimateNote: estimated ? text("Estimate based on today’s token settings. The settings at the time of this transfer could not be confirmed.") : undefined,
    raw: transfer.rawAmount ?? (rawUnits ? transfer.amount : null),
  };
}
