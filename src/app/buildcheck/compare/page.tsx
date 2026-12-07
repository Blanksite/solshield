import { BuildEvidence, BuildLabel, BuildNumber, BuildTime } from "@/components/buildcheck/BuildTechnicalText";
import Link from "next/link";
import type { Metadata } from "next";
import { ArrowLeft, ArrowUpRight } from "lucide-react";
import { LanguageSelect } from "@/components/SiteLanguage";
import { BuildCheckPageText } from "@/components/buildcheck/BuildCheckPageText";
import ThemeToggleButton from "@/components/ThemeToggleButton";
import { getBuildCheckReportPermalink } from "@/lib/buildcheck/report-store";
import { compareHolderScans, exclusionChanges, observationFromReport, parseCompareReportId, snapshotHeight, type HolderObservation } from "@/lib/buildcheck/holder-comparison";
import type { HolderSnapshot } from "@/lib/holder-concentration";
import earlier from "../../../../public/examples/holders/shield-before.json";
import later from "../../../../public/examples/holders/shield-after.json";
import style from "./holders.module.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Compare holder snapshots · SolShield BuildCheck" };

function example(data: typeof earlier | typeof later, file: string): HolderObservation {
  return { id: file, link: "/examples/holders/" + file + ".json", observedAt: data.observedAt, mint: data.mint,
    network: "solana:mainnet", networkLabel: "Solana Mainnet", snapshot: data.holderSnapshot as HolderSnapshot, owners: data.topSampledOwners.slice(0, 5) };
}

function Snapshot({ record, title }: { record: HolderObservation; title: string }) {
  const s = record.snapshot;
  const h = snapshotHeight(s);
  return <section className={style.snapshot}>
    <h3><BuildLabel text={title} /></h3>
    <p className={style.time}><BuildTime value={record.observedAt} /> UTC</p>
    <dl><div><dt><BuildCheckPageText name="top5" /></dt><dd><BuildNumber style="percent" value={s?.walletTop5Pct} /></dd></div>
      <div><dt><BuildCheckPageText name="topRaw" /></dt><dd><BuildNumber style="percent" value={s?.sampledAccounts ? s.rawTop5Pct : null} /></dd></div>
      <div><dt><BuildCheckPageText name="pool" /></dt><dd><BuildNumber style="percent" value={s?.poolPct} /></dd></div>
      <div><dt><BuildCheckPageText name="staking" /></dt><dd><BuildNumber style="percent" value={s?.stakingPct} /></dd></div>
      <div><dt><BuildCheckPageText name="burn" /></dt><dd><BuildNumber style="percent" value={s?.burnPct} /></dd></div>
      <div><dt><BuildCheckPageText name="sample" /></dt><dd>{s ? <>{s.sampledAccounts} <BuildLabel text="accounts ·" /> {s.source.toUpperCase()}</> : <BuildLabel text={"Unrecorded"} />}</dd></div>
      <div><dt>{record.supply?.atSnapshot ? <BuildLabel text={"Supply at observation"} /> : <BuildLabel text={"Reported total supply"} />}</dt><dd>{record.supply ? (
        <><code>{record.supply.raw}</code><small className={style.time}><BuildLabel text={" base units · "} />{record.supply.decimals}<BuildLabel text={" decimals"} /></small></>
      ) : <BuildLabel text={"Unrecorded"} />}</dd></div>
      <div><dt>{record.network === "solana:mainnet" ? "Slot" : <BuildLabel text={"Block"} />}</dt><dd>{h == null ? <BuildLabel text="Unrecorded" /> : <BuildNumber value={h} />}</dd></div>
    </dl>
    <a href={record.link}><BuildLabel text={"Open source "} />{record.link.endsWith(".json") ? <BuildLabel text={"snapshot"} /> : <BuildLabel text={"report"} />} <ArrowUpRight size={15}/></a>
  </section>;
}

function Compare({ one, two }: { one: HolderObservation; two: HolderObservation }) {
  const result = compareHolderScans(one, two);
  if (result.error) return <p role="status" className={style.notice}><BuildEvidence text={result.error} /></p>;
  const { before, after, change, reason } = result;
  if (!before || !after) return null;
  const walletsA = new Map(before.owners.map(row => [row.address, row]));
  const walletsB = new Map(after.owners.map(row => [row.address, row]));
  const wallets = [...new Set([...walletsB.keys(), ...walletsA.keys()])];
  const excluded = exclusionChanges(before, after);
  return <div className={style.results}>
    <div className={style.intro}><div><p className={style.eyebrow}>{after.networkLabel}</p><h2><BuildCheckPageText name="holderShare" /></h2><code>{after.mint}</code></div>
      {change != null && <div className={style.delta}><strong>{change === 0 ? <BuildLabel text="No change" /> : <BuildNumber value={change} style="points" signed />}</strong><span><BuildCheckPageText name="change" /></span></div>}</div>
    {reason && <p className={style.notice}><BuildEvidence text={reason} /> <BuildCheckPageText name="eachValue" /></p>}
    {before.supply && after.supply && before.supply.raw !== after.supply.raw && (
      <p className={style.notice}><BuildLabel text={"The scans report different total supplies. Percentage changes can come from supply, wallet balances, or both."} /></p>
    )}
    {after.network === "solana:mainnet" && <p className={style.lead}><BuildLabel text={"Raw Top‑5 ranks token accounts. Filtered Top‑5 excludes identified pools, staking accounts and burns, groups the remaining accounts by owner, then ranks the wallets again."} /></p>}
    <div className={style.pair}><Snapshot title="Earlier snapshot" record={before}/><Snapshot title="Later snapshot" record={after}/></div>
    <section className={style.details}><h2><BuildCheckPageText name="exclude" /></h2>
      <p><BuildCheckPageText name="excludeDesc" /></p>
      {excluded.length ? <ul>{excluded.map(({ address, old, next, label }) => <li key={address}><div><strong>{next?.protocol ?? old?.protocol ?? next?.kind ?? old?.kind}</strong><code>{address}</code><small><BuildLabel text={label} /></small></div>
        <b>{old ? <BuildNumber style="percent" value={old.pctOfSupply} /> : <BuildLabel text={"Unlisted"} />} → {next ? <BuildNumber style="percent" value={next.pctOfSupply} /> : <BuildLabel text={"Unlisted"} />}</b></li>)}</ul> : <p><BuildCheckPageText name="noExclude" /></p>}</section>
    <section className={style.details}><h2><BuildCheckPageText name="topWallets" /></h2>
      <p><BuildLabel text={"Percentages use each scan’s total supply. Token amounts are the sampled balances for that owner. A missing row does not establish a sale."} /></p>
      {wallets.length ? <div className={style.scroll}><table><thead><tr><th><BuildCheckPageText name="wallet" /></th><th><BuildCheckPageText name="earlier" /></th><th><BuildCheckPageText name="later" /></th><th><BuildCheckPageText name="changeBal" /></th></tr></thead><tbody>{wallets.map(address => {
        const a = walletsA.get(address), b = walletsB.get(address);
        const delta = !reason && a && b && Number.isFinite(a.uiAmount) && Number.isFinite(b.uiAmount) ? b.uiAmount - a.uiAmount : null;
        return <tr key={address}><th><code>{address}</code></th>{[a, b].map((row,i) =>
          <td key={i}>{row ? <><b><BuildNumber style="percent" value={row.pctOfSupply} /></b><small>{Number.isFinite(row.uiAmount) ? <><BuildNumber value={row.uiAmount} /> <BuildLabel text="tokens" /></> : <BuildLabel text={"Amount unavailable"} />}</small></> : <BuildLabel text={"Outside listed top five"} />}</td>)}
          <td>{delta == null ? <BuildLabel text={"Unavailable"} /> : <><BuildNumber value={delta} signed /> <BuildLabel text="tokens" /></>}</td></tr>;
      })}</tbody></table></div> : <p><BuildCheckPageText name="rankingNone" /></p>}</section>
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
      <div className="flex flex-wrap items-center gap-2"><LanguageSelect /><ThemeToggleButton /></div>
    </div>
    <h1><BuildCheckPageText name="compare" /></h1><p className={style.lead}><BuildCheckPageText name="cmpLead" /></p>
    <form action="/buildcheck/compare" method="get" className={style.form}>
      <label><BuildCheckPageText name="firstReport" /><input name="from" defaultValue={from} required maxLength={1500} placeholder="URL / bc_…"/></label>
      <label><BuildCheckPageText name="secondReport" /><input name="to" defaultValue={to} required maxLength={1500} placeholder="URL / bc_…"/></label>
      <button><BuildCheckPageText name="compareScans" /></button>
    </form>
    {demo ? <p className={style.demo}><strong><BuildCheckPageText name="example" /></strong> <BuildCheckPageText name="exampleDesc" /></p> : <Link className={style.example} href="/buildcheck/compare?example=shield"><BuildCheckPageText name="openExample" /> <ArrowUpRight size={15}/></Link>}
    {error ? <p className={style.notice} role="status"><BuildEvidence text={error} /></p> : pair.length === 2 ? <Compare one={pair[0]} two={pair[1]}/> : (from || to) ? <p className={style.notice}><BuildCheckPageText name="otherReport" /></p> : null}
  </div></main>;
}
