import type { SiteLanguage } from "@/lib/site-language";
import type { DeterministicSimulationReport } from "@/lib/solana-parser";
import type { RpcTxSimulationReport } from "@/lib/tx-simulator";
import { getTransactionEffectPreview } from "@/lib/tx-effect-preview";
import { studioText, type StudioMessage } from "./studio-copy";
import styles from "./SecuritySuite.module.css";

const authorityTitles = {
  mint: "Token mint authority",
  freeze: "Token freeze authority",
  owner: "Token account owner",
  close: "Token account close authority",
} satisfies Record<string, StudioMessage>;

export default function TxEffectPreview({
  report, rpc, signer, lang, darkMode,
}: {
  report: DeterministicSimulationReport;
  rpc: RpcTxSimulationReport | null;
  signer: string;
  lang: SiteLanguage;
  darkMode: boolean;
}) {
  const t = (message: StudioMessage) => studioText(lang, message);
  const preview = getTransactionEffectPreview(report, rpc, signer);
  const status = rpc?.status === "SIMULATED_ERROR" ? t("Simulation failed. Showing decoded instructions.")
    : rpc?.status === "RPC_UNAVAILABLE" ? t("RPC simulation unavailable. Showing decoded instructions.")
    : preview.simulated ? t("Simulated wallet balance changes") : t("Requested transfers decoded from instructions");
  const assetLabel = (asset: string) => asset === "SOL" ? "SOL" : `SPL · ${asset.slice(0, 4)}…${asset.slice(-4)}`;
  const addressLine = (label: StudioMessage, address?: string) => (
    <p className={`mt-0.5 break-all text-xs ${styles.studioMuted}`}>
      {t(label)} · {address ? <code>{address}</code> : t("Address unresolved")}
    </p>
  );
  const panel = `min-w-0 rounded-xl border p-3.5 ${darkMode ? "border-white/15 bg-white/[0.03]" : "border-black/15 bg-[#FAF9F6]"}`;

  return (
    <section aria-labelledby="tx-effects-title" className="grid gap-3">
      <div>
        <h3 id="tx-effects-title" className="text-lg font-semibold">{t("Before you sign")}</h3>
        <p className={`mt-1 text-sm ${styles.studioMuted}`}>
          {status} {preview.partial && t("Some effects could not be verified.")}
        </p>
        {addressLine("Wallet reviewed", preview.wallet)}
        {!signer && preview.wallet && (
          <p className={`mt-1 text-xs ${styles.studioMuted}`}>{t("Showing the fee payer’s balances. Add a signer address to review a different wallet.")}</p>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {(["OUT", "IN"] as const).map((direction) => {
          const rows = preview.movements.filter((row) => row.direction === direction);
          const amountColor = direction === "OUT"
            ? darkMode ? "text-rose-300" : "text-rose-700"
            : darkMode ? "text-emerald-300" : "text-emerald-800";
          return (
            <div key={direction} className={panel}>
              <h4 className="text-sm font-semibold">{t(direction === "OUT" ? "Assets out" : "Assets in")}</h4>
              {rows.length ? (
                <ul className="mt-2 space-y-2.5">
                  {rows.map((row, i) => (
                    <li key={i}>
                      <div className={`break-all font-mono text-base font-semibold ${amountColor}`} title={row.asset}>
                        {direction === "OUT" ? "−" : "+"}{row.amount} {assetLabel(row.asset)}
                      </div>
                      {addressLine(preview.simulated ? "Affected account" : direction === "OUT" ? "Receiving address" : "Sending address", row.address)}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className={`mt-2 text-sm ${styles.studioMuted}`}>{t(preview.partial ? "No amount verified yet." : "No matching change observed.")}</p>
              )}
            </div>
          );
        })}
      </div>

      <div className={panel}>
        <h4 className="text-sm font-semibold">{t("Permission changes")}</h4>
        {preview.permissions.length ? (
          <ul className="mt-2 space-y-3">
            {preview.permissions.map((change, i) => {
              const title: StudioMessage = change.kind === "grant" ? "Grant spending permission"
                : change.kind === "revoke" ? "Revoke spending permission"
                : change.kind === "close" ? "Close token account"
                : change.authority ? authorityTitles[change.authority] : "Change authority";
              return (
                <li key={i}>
                  <strong className="text-sm">{t(title)}</strong>
                  <p className={`text-xs ${styles.studioMuted}`}>{t(change.simulated ? "Seen in simulation" : "Read from instructions")}</p>
                  {change.kind === "grant" && (
                    <p className="text-sm">
                      {t("Spending limit")} · {change.amount === undefined ? t("Amount unresolved")
                        : `${change.amount}${change.rawUnits ? ` ${t("raw token units")}` : change.asset ? ` ${assetLabel(change.asset)}` : ""}`}
                    </p>
                  )}
                  {change.asset && addressLine("Token account or mint", change.asset)}
                  {addressLine("Affected account", change.account)}
                  {change.kind === "grant" && addressLine("Granted to", change.target)}
                  {change.kind === "close" && addressLine("Rent refund goes to", change.target)}
                  {change.kind === "authority" && (change.removed
                    ? <p className="text-sm">{t("Authority removed")}</p> : addressLine("New authority", change.target))}
                </li>
              );
            })}
          </ul>
        ) : <p className={`mt-2 text-sm ${styles.studioMuted}`}>{t("No permission change identified in the reviewed data.")}</p>}
      </div>

      {preview.transfers.length > 0 && (
        <details className={panel} open={!preview.simulated && preview.transfers.some((row) => row.asset !== "SOL") ? true : undefined}>
          <summary className="cursor-pointer text-sm font-semibold">{t("Requested transfers")}</summary>
          <ul className="mt-2 space-y-2.5">
            {preview.transfers.map((row, i) => (
              <li key={i}>
                <strong className="break-all font-mono text-sm" title={row.asset}>
                  {row.amount} {row.rawUnits ? t("raw token units") : row.asset ? assetLabel(row.asset) : "SPL"}
                </strong>
                {addressLine("Sending address", row.from)}
                {addressLine("Receiving address", row.to)}
              </li>
            ))}
          </ul>
        </details>
      )}

      <div className={`text-xs ${styles.studioMuted}`}>
        {addressLine("Fee payer", preview.feePayer)}
        {preview.fee !== null && <p>{t("Network fee")} · {preview.fee} SOL</p>}
        {preview.simulated && preview.wallet === preview.feePayer && <p>{t("Simulated SOL balance changes include any fee charged to the reviewed wallet.")}</p>}
      </div>
    </section>
  );
}
