import type { Metadata } from "next";
import DetoxMonitor from "@/components/wallet-detox/DetoxMonitor";
import { normalizeWatchTarget } from "@/lib/detox-monitor/permissions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Wallet permission monitor · SolShield",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function MonitorPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const view = params.tab === "reminders" || params.verify !== undefined || params.unsubscribe !== undefined ? "reminders" : "watchlist";
  if (params.verify !== undefined || params.unsubscribe !== undefined) {
    const verifying = params.verify !== undefined;
    const token = verifying ? params.verify : params.unsubscribe;
    return <DetoxMonitor view={view} link={{
      kind: verifying ? "verify-email" : "unsubscribe",
      token: typeof token === "string" && !(verifying && params.unsubscribe !== undefined) ? token : "",
    }} />;
  }
  let initialTarget;
  if (view === "watchlist" && typeof params.network === "string" && typeof params.address === "string") {
    try { initialTarget = normalizeWatchTarget(params.network, params.address); }
    catch { /* The blank form stays available for invalid shared links. */ }
  }
  return <DetoxMonitor key={initialTarget ? initialTarget.network + ":" + initialTarget.address : "monitor"} view={view} initialTarget={initialTarget} />;
}
