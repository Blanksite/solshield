import Link from "next/link";
import type { Metadata } from "next";
import { ArrowLeft, ArrowUpRight } from "lucide-react";
import ThemeToggleButton from "@/components/ThemeToggleButton";
import { getBuildCheckReportPermalink } from "@/lib/buildcheck/report-store";
import { compareHolderScans, exclusionChanges, observationFromReport, parseCompareReportId, snapshotHeight, type HolderObservation } from "@/lib/buildcheck/holder-comparison";
import type { HolderSnapshot } from "@/lib/holder-concentration";
import earlier from "../../../../public/examples/holders/shield-before.json";
import later from "../../../../public/examples/holders/shield-after.json";
import style from "./holders.module.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Compare holder snapshots · SolShield BuildCheck" };

const percent = (value?: number | null) => value != null && Number.isFinite(value) ? value.toFixed(2) + "%" : "Unavailable";
const units = (value: number) => value.toLocaleString("en-US", { maximumFractionDigits: 9 });
function example(data: typeof earlier | typeof later, file: string): HolderObservation {
  return { id: file, link: "/examples/holders/" + file + ".json", observedAt: data.observedAt, mint: data.mint,
    network: "solana:mainnet", networkLabel: "Solana Mainnet", snapshot: data.holderSnapshot as HolderSnapshot, owners: data.topSampledOwners.slice(0, 5) };
}

function Snapshot({ record, title }: { record: HolderObservation; title: string }) {
  const s = record.snapshot;
  const h = snapshotHeight(s);
  const date = new Date(record.observedAt).toISOString().replace("T", " ").slice(0, 19);
  return <section className={style.snapshot}>
    <h3>{title}</h3>
    <p className={style.time}>{date} UTC</p>
    <dl><div><dt>Filtered top five</dt><dd>{percent(s?.walletTop5Pct)}</dd></div>
      <div><dt>Raw top five accounts</dt><dd>{percent(s?.sampledAccounts ? s.rawTop5Pct : null)}</dd></div>
      <div><dt>Pool share excluded</dt><dd>{percent(s?.poolPct)}</dd></div>
      <div><dt>Staking share excluded</dt><dd>{percent(s?.stakingPct)}</dd></div>
      <div><dt>Burn share excluded</dt><dd>{percent(s?.burnPct)}</dd></div>
      <div><dt>Sample coverage</dt><dd>{s ? s.sampledAccounts + " accounts · " + s.source.toUpperCase() : "Unrecorded"}</dd></div>
      <div><dt>{record.supply?.atSnapshot ? "Supply at observation" : "Reported total supply"}</dt><dd>{record.supply ? (
        <><code>{record.supply.raw}</code><small className={style.time}> base units · {record.supply.decimals} decimals</small></>
      ) : "Unrecorded"}</dd></div>
      <div><dt>{record.network === "solana:mainnet" ? "Slot" : "Block"}</dt><dd>{h ?? "Unrecorded"}</dd></div>
    </dl>
    <a href={record.link}>Open source {record.link.endsWith(".json") ? "snapshot" : "report"} <ArrowUpRight size={15}/></a>
  </section>;
}

function Compare({ one, two }: { one: HolderObservation; two: HolderObservation }) {
  const result = compareHolderScans(one, two);
  if (result.error) return <p role="status" className={style.notice}>{result.error}</p>;
  const { before, after, change, reason } = result;
  if (!before || !after) return null;
  const walletsA = new Map(before.owners.map(row => [row.address, row]));
  const walletsB = new Map(after.owners.map(row => [row.address, row]));
  const wallets = [...new Set([...walletsB.keys(), ...walletsA.keys()])];
  const excluded = exclusionChanges(before, after);
  const pctChange = change === 0 ? "No change" : (change != null && change > 0 ? "+" : "") + change?.toFixed(2) + " pp";
  return <div className={style.results}>
    <div className={style.intro}><div><p className={style.eyebrow}>{after.networkLabel}</p><h2>Top-five holder share</h2><code>{after.mint}</code></div>
      {change != null && <div className={style.delta}><strong>{pctChange}</strong><span>Change in reported share</span></div>}</div>
    {reason && <p className={style.notice}>{reason} The recorded values are shown separately.</p>}
    {before.supply && after.supply && before.supply.raw !== after.supply.raw && (
      <p className={style.notice}>The scans report different total supplies. Percentage changes can come from supply, wallet balances, or both.</p>
    )}
    {after.network === "solana:mainnet" && <p className={style.lead}>Raw Top‑5 ranks token accounts. Filtered Top‑5 excludes identified pools, staking accounts and burns, groups the remaining accounts by owner, then ranks the wallets again.</p>}
    <div className={style.pair}><Snapshot title="Earlier snapshot" record={before}/><Snapshot title="Later snapshot" record={after}/></div>
    <section className={style.details}><h2>Excluded accounts</h2>
      <p>Each row matches an account by address. An account listed in just one snapshot may have entered or left the sample.</p>
      {excluded.length ? <ul>{excluded.map(({ address, old, next, label }) => <li key={address}><div><strong>{next?.protocol ?? old?.protocol ?? next?.kind ?? old?.kind}</strong><code>{address}</code><small>{label}</small></div>
        <b>{old ? percent(old.pctOfSupply) : "Unlisted"} → {next ? percent(next.pctOfSupply) : "Unlisted"}</b></li>)}</ul> : <p>No excluded accounts were listed in these records.</p>}</section>
    <section className={style.details}><h2>Wallets in the top five</h2>
      <p>Percentages use each scan’s total supply. Token amounts are the sampled balances for that owner. A missing row does not establish a sale.</p>
      {wallets.length ? <div className={style.scroll}><table><thead><tr><th>Wallet</th><th>Earlier</th><th>Later</th><th>Sampled balance change</th></tr></thead><tbody>{wallets.map(address => {
        const a = walletsA.get(address), b = walletsB.get(address);
        const delta = !reason && a && b && Number.isFinite(a.uiAmount) && Number.isFinite(b.uiAmount) ? b.uiAmount - a.uiAmount : null;
        return <tr key={address}><th><code>{address}</code></th>{[a, b].map((row,i) =>
          <td key={i}>{row ? <><b>{percent(row.pctOfSupply)}</b><small>{Number.isFinite(row.uiAmount) ? units(row.uiAmount) + " tokens" : "Amount unavailable"}</small></> : "Outside listed top five"}</td>)}
          <td>{delta == null ? "Unavailable" : (delta > 0 ? "+" : "") + units(delta) + " tokens"}</td></tr>;
      })}</tbody></table></div> : <p>These reports did not retain ranked wallet addresses.</p>}</section>
  </div>;
}

export default async function HolderComparePage({searchParams}: {searchParams: Promise<Record<string, string | string[] | undefined>>}) {
  const params = await searchParams;
  const from = typeof params.from === "string" ? params.from.trim().slice(0, 1501) : "";
  const to = typeof params.to === "string" ? params.to.trim().slice(0, 1501) : "";
  const demo = params.example === "shield" && !from && !to;
  const ids = [parseCompareReportId(from), parseCompareReportId(to)];
  let error = "";
  let pair: HolderObservation[] = [];
  if (demo) pair = [example(earlier, "shield-before"), example(later, "shield-after")];
  else if (from && to) {
    if (!ids[0] || !ids[1]) error = "Enter a BuildCheck report ID or a report link from sol-shield.xyz.";
    else if (ids[0] === ids[1]) error = "Choose two different scans.";
    else {
      const reports = await Promise.all(ids.map(id => getBuildCheckReportPermalink(id!)));
      if (reports.some(report => !report)) error = "A report is private, expired, or unavailable. Try another public report.";
      else {
        pair = reports.flatMap(report => {const record = report && observationFromReport(report); return record ? [record] : [];});
        if (pair.length !== 2) error = "Both reports need matching contract and token metadata to compare holder snapshots.";
      }
    }
  }
  return <main className={`solshield-subpage ${style.page}`}><div className={style.wrap}>
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
      <Link className={style.back} href="/buildcheck"><ArrowLeft size={16}/> BuildCheck</Link>
      <ThemeToggleButton />
    </div>
    <h1>Compare holder snapshots</h1><p className={style.lead}>See how the top five changed, which wallets were counted, and which vaults were excluded.</p>
    <form action="/buildcheck/compare" method="get" className={style.form}>
      <label>First report<input name="from" defaultValue={from} required maxLength={1500} placeholder="Report link or bc_…"/></label>
      <label>Second report<input name="to" defaultValue={to} required maxLength={1500} placeholder="Report link or bc_…"/></label>
      <button>Compare scans</button>
    </form>
    {demo ? <p className={style.demo}><strong>$SHIELD example</strong> · Two archived Solana mainnet observations.</p> : <Link className={style.example} href="/buildcheck/compare?example=shield">View the $SHIELD example <ArrowUpRight size={15}/></Link>}
    {error ? <p className={style.notice} role="status">{error}</p> : pair.length === 2 ? <Compare one={pair[0]} two={pair[1]}/> : (from || to) ? <p className={style.notice}>Add the other report to compare the two scans.</p> : null}
  </div></main>;
}
