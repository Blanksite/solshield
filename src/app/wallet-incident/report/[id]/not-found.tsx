import Link from "next/link";
import s from "./report.module.css";

export default function ReportNotFound() {
  return <main className={s.page}><div className={s.shell}>
    <header className={s.nav}><Link className={s.brand} href="/"><img src="/logo.png" width={32} height={32} alt="" /> SolShield</Link></header>
    <div className={s.hero}><p className={s.label}>Wallet Incident Analyst</p><h1>Report unavailable</h1>
      <p className={s.scope}>Check the shared link, or ask the sender to share the report again.</p>
      <Link href="/wallet-incident" className={s.tx}>Open Wallet Incident Analyst</Link>
    </div>
  </div></main>;
}
