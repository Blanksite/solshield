"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import bs58 from "bs58";
import { ArrowRight, Bell, Check, ChevronRight, LoaderCircle, ShieldCheck, Wallet } from "lucide-react";
import { useSiteLanguage } from "@/components/SiteLanguage";
import { monitorText, type DetoxMonitorKey } from "./DetoxMonitorCopy";
import WalletChangesPanel from "./WalletChangesPanel";
import type { WalletChanges } from "@/lib/detox-monitor/changes";
import { walletDetoxHref } from "@/lib/wallet-terminal-links";
import { DEFAULT_REMINDER, REMINDER_UNITS, type ReminderPreferences } from "@/lib/detox-monitor/preferences";
import WalletDetoxShell, { DETOX_REMINDERS, DETOX_WATCHLIST } from "./WalletDetoxShell";
import {
  DetoxRemindersScheduleStack,
  DetoxWatchlistDeck,
  DetoxWatchlistSummary,
  type DetoxMonitorWalletRow,
} from "./DetoxMonitorCards";
import styles from "./DetoxMonitor.module.css";

const NETWORKS = {
  solana: "Solana", ethereum: "Ethereum", base: "Base", arbitrum: "Arbitrum",
  optimism: "Optimism", polygon: "Polygon", bsc: "BNB Smart Chain", robinhood: "Robinhood Chain",
} as const;
type Network = keyof typeof NETWORKS;
type WalletRow = {
  id: string; paused: boolean; address: string; network: Network; label: string;
  permissionCount: number; dueAt: number; reviewedAt: number | null;
  changes?: WalletChanges;
  permissions: { key: string; label: string }[]; activeCount: number | null; reminder: ReminderPreferences;
};
type Dashboard = {
  holder: string | null; wallets: WalletRow[]; limit: number; email: string | null; emailVerified: boolean; deliveryUnconfirmed?: boolean;
};
type ActionLink = { kind: "verify-email" | "unsubscribe"; token: string };
type Notice = { key: DetoxMonitorKey; error?: boolean; changeWalletId?: string };
type ReminderDraft = Omit<ReminderPreferences, "interval"> & { interval: string };
type WalletProvider = {
  connect(): Promise<{ publicKey: { toString(): string } }>;
  publicKey?: { toString(): string } | null;
  signMessage(data: Uint8Array, encoding?: "utf8"): Promise<{ signature: Uint8Array } | Uint8Array>;
};

const endpoint = "/api/wallet-detox/monitor";

class MonitorError extends Error {
  constructor(readonly reason: DetoxMonitorKey) { super(reason); }
}

async function request<T>(body?: Record<string, unknown>): Promise<T> {
  const response = await fetch(endpoint, {
    method: body ? "POST" : "GET", credentials: "same-origin", cache: "no-store",
    ...(body && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
  const data = await response.json();
  if (response.ok && data.ok) return data;
  const code = String(data.code ?? "").toLowerCase();
  if (/token|link/.test(code) && (body?.action === "verify-email" || body?.action === "unsubscribe")) throw new MonitorError("invalidLink");
  if (response.status === 401) throw new MonitorError("expiredSession");
  if (code === "changes_busy") throw new MonitorError("changesBusy");
  if (code === "changes_unavailable") throw new MonitorError("changesUnavailable");
  if (code === "changes_conflict" || ((code === "wallet_missing" || code === "wallet_limit") &&
    (body?.action === "check-changes" || body?.action === "change-alerts"))) throw new MonitorError("changesConflict");
  if (code === "verify_required") throw new MonitorError("changesVerify");
  if (response.status === 429) throw new MonitorError("rateLimit");
  if (/limit|capacity/.test(code) && body?.action === "add-wallet") throw new MonitorError("full");
  if (/duplicate|exists/.test(code)) throw new MonitorError("duplicate");
  if (code === "email_unavailable") throw new MonitorError("emailUnavailable");
  if (code === "invalid_reminder") throw new MonitorError("invalidReminder");
  if (code === "reminder_conflict" || (code === "wallet_missing" && body?.action === "update-reminder")) throw new MonitorError("reminderConflict");
  if (response.status === 400 && body?.action === "add-wallet") throw new MonitorError("invalid");
  if (response.status >= 500 && (body?.action === "add-wallet" || body?.action === "update-reminder")) throw new MonitorError("temporary");
  throw new MonitorError("fail");
}

function browserWallet(): WalletProvider | undefined {
  const w = window as unknown as { phantom?: { solana?: WalletProvider }; solflare?: WalletProvider; solana?: WalletProvider };
  return [w.phantom?.solana, w.solflare, w.solana].find(p => typeof p?.signMessage === "function");
}

const short = (address: string) => address.slice(0, 6) + "…" + address.slice(-5);
const draftReminder = (reminder: ReminderPreferences): ReminderDraft => ({ ...reminder, interval: String(reminder.interval) });
const scopeLabel = (scope: ReminderPreferences["scope"]) => scope === "unlimited" ? "unlimitedApprovals" : "allApprovals";
const durationUnits = { days: "day", weeks: "week", months: "month" } as const;

function ReminderFields({ value, onChange, t, disabled, editing = false }: {
  value: ReminderDraft;
  onChange(value: ReminderDraft): void;
  t(key: DetoxMonitorKey): string;
  disabled: boolean;
  editing?: boolean;
}) {
  return <fieldset className={styles.reminderFields} disabled={disabled}>
    <div className={styles.durationFields}>
      <label>{t("interval")}<input type="number" autoFocus={editing} required min={1} step={1} inputMode="numeric"
        value={value.interval} onChange={e => onChange({ ...value, interval: e.target.value })} /></label>
      <label>{t("unit")}<select value={value.unit} onChange={e => onChange({ ...value, unit: e.target.value as ReminderDraft["unit"] })}>
        {REMINDER_UNITS.map(unit => <option value={unit} key={unit}>{t(unit)}</option>)}
      </select></label>
    </div>
    <label>{t("scope")}<select value={value.scope} onChange={e => onChange({ ...value, scope: e.target.value as ReminderDraft["scope"] })}>
      <option value="all">{t("allApprovals")}</option>
      <option value="unlimited">{t("unlimitedApprovals")}</option>
    </select></label>
  </fieldset>;
}

export default function DetoxMonitor({ link = null, view = "watchlist", initialTarget }: {
  link?: ActionLink | null;
  view?: "watchlist" | "reminders";
  initialTarget?: { address: string; network: string };
}) {
  const { lang } = useSiteLanguage();
  const t = (key: DetoxMonitorKey) => monitorText(lang, key);
  const [state, setState] = useState<Dashboard | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const working = useRef(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [initialError, setInitialError] = useState(false);
  const [confirmedLink, setConfirmedLink] = useState(false);
  const [adding, setAdding] = useState(Boolean(initialTarget));
  const [address, setAddress] = useState(initialTarget?.address ?? "");
  const [network, setNetwork] = useState<Network>((initialTarget?.network as Network) ?? "solana");
  const [label, setLabel] = useState("");
  const [reminder, setReminder] = useState(() => draftReminder(DEFAULT_REMINDER));
  const [editingReminder, setEditingReminder] = useState<string | null>(null);
  const [emailInput, setEmailInput] = useState("");
  const [editingEmail, setEditingEmail] = useState(false);
  const [confirmRemoval, setConfirmRemoval] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<"deck" | "list">("deck");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [phantomLink, setPhantomLink] = useState<string | null>(null);
  const sync = useCallback(async () => {
    const next = await request<Dashboard>();
    setState(next);
    setInitialError(false);
  }, []);

  useEffect(() => {
    if (link) return;
    let live = true;
    const mobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
      (/Macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
    if (mobile && !browserWallet()) {
      const next = new URL(initialTarget || view === "watchlist" ? DETOX_WATCHLIST : DETOX_REMINDERS, window.location.origin);
      if (initialTarget) {
        next.searchParams.set("address", initialTarget.address);
        next.searchParams.set("network", initialTarget.network);
      }
      setPhantomLink("https://phantom.com/ul/browse/" + encodeURIComponent(next.href) + "?ref=" + encodeURIComponent(window.location.origin));
    } else setPhantomLink(null);
    request<Dashboard>().then(next => { if (live) setState(next); })
      .catch(error => {
        if (!live) return;
        setInitialError(true);
        if (error instanceof MonitorError) setNotice({ key: error.reason, error: true });
      });
    return () => { live = false; };
  }, [link, initialTarget, view]);

  async function act(name: string, action: () => Promise<void>, success?: DetoxMonitorKey, changeWalletId?: string) {
    if (working.current) return;
    working.current = true;
    setBusy(name);
    setNotice(null);
    try {
      await action();
      if (success) setNotice({ key: success });
    } catch (error) {
      const code = error && typeof error === "object" && "code" in error ? error.code : null;
      const key = error instanceof MonitorError ? error.reason : code === 4001 ? "refused" : "fail";
      if (key === "expiredSession") {
        setState({ holder: null, wallets: [], email: null, emailVerified: false, limit: 2 });
      }
      setNotice({ key, error: true, changeWalletId: key === "expiredSession" ? undefined : changeWalletId });
    } finally {
      working.current = false;
      setBusy(null);
    }
  }

  async function signIn() {
    const wallet = browserWallet();
    if (!wallet) throw new MonitorError("provider");
    const connected = await wallet.connect();
    const holder = connected.publicKey.toString();
    const challenge = await request<{ nonce: string; message: string }>({ action: "challenge", holder });
    const signed = await wallet.signMessage(new TextEncoder().encode(challenge.message), "utf8");
    if (wallet.publicKey && wallet.publicKey.toString() !== holder) throw new MonitorError("sessionChanged");
    const raw = signed instanceof Uint8Array ? signed : signed.signature;
    await request({ action: "login", holder, nonce: challenge.nonce, signature: bs58.encode(raw) });
    await sync();
  }

  async function enrollEmail(email: string) {
    const { verificationSent } = await request<{ verificationSent: boolean }>({ action: "set-email", email });
    setEmailInput("");
    setEditingEmail(false);
    await sync();
    setNotice({ key: verificationSent ? "sent" : "verified" });
  }

  const spin = <LoaderCircle size={16} className={styles.spin} aria-hidden="true" />;
  const date = (ms: number) => new Intl.DateTimeFormat(lang, { dateStyle: "medium" }).format(ms);
  const duration = ({ interval, unit }: ReminderPreferences) =>
    new Intl.NumberFormat(lang, { style: "unit", unit: durationUnits[unit], unitDisplay: "long" }).format(interval);
  const selectedReminder = () => ({ ...reminder, interval: Number(reminder.interval) });
  const verifyLink = link?.kind === "verify-email";
  const noticeEl = <div className={styles.noticeWrap} role="status" aria-live="polite" aria-atomic="true">
    {notice && !notice.changeWalletId && <p className={notice.error ? styles.danger : styles.message}>{t(notice.key)}</p>}
  </div>;
  const full = !!state && state.wallets.length >= state.limit;
  const hasPending = !!state?.wallets.some(w => !w.paused && w.reviewedAt === null);

  const watchlist = view === "watchlist";
  const selected = state?.wallets.find(w => w.id === selectedId)
    ?? state?.wallets.filter(w => !w.paused).at(-1) ?? state?.wallets.at(-1);
  const networkName = (net: string) => NETWORKS[net as Network] ?? net;

  const startEditReminder = (w: DetoxMonitorWalletRow) => {
    setAdding(false);
    setConfirmRemoval(null);
    setReminder(draftReminder(w.reminder));
    setEditingReminder(w.id);
  };

  const startConfirmRemove = (w: DetoxMonitorWalletRow) => {
    setEditingReminder(null);
    setConfirmRemoval(w.id);
  };

  const renderEditReminderForm = (w: DetoxMonitorWalletRow) =>
    editingReminder === w.id && !w.paused && w.reviewedAt === null ? (
      <form className={styles.addForm} onSubmit={e => {
        e.preventDefault();
        void act("reminder", async () => {
          await request({ action: "update-reminder", id: w.id, reminder: selectedReminder() });
          setEditingReminder(null);
          await sync();
        }, "reminderSaved");
      }}>
        <p>{t("editHelp")}</p>
        <ReminderFields value={reminder} onChange={setReminder} t={t} disabled={!!busy} editing />
        <div className={styles.buttons}>
          <button className={styles.primary} disabled={!!busy} type="submit">
            {busy === "reminder" && spin}{t("saveReminder")}
          </button>
          <button type="button" className={styles.textButton} disabled={!!busy} onClick={() => setEditingReminder(null)}>
            {t("cancel")}
          </button>
        </div>
      </form>
    ) : null;

  const renderRemoveConfirmBox = (w: DetoxMonitorWalletRow) =>
    confirmRemoval === w.id ? (
      <div className={styles.confirm}>
        <span>{t("confirmRemove")}</span>
        <div className={styles.buttons}>
          <button type="button" className={styles.secondary} disabled={!!busy} onClick={() => void act("remove", async () => {
            await request({ action: "remove-wallet", id: w.id }); setConfirmRemoval(null); await sync();
          }, "removed")}>{t("remove")}</button>
          <button type="button" className={styles.textButton} disabled={!!busy} onClick={() => setConfirmRemoval(null)}>{t("cancel")}</button>
        </div>
      </div>
    ) : null;

  return <WalletDetoxShell section={view}>
    <main className={`${styles.page} ${styles.main}`}>
      {link ? <section className={styles.linkBox}>
        <Bell size={22} className={styles.tint} aria-hidden="true" />
        <h1>{t(confirmedLink ? verifyLink ? "verified" : "stopped" : verifyLink ? "verTitle" : "unsubscribe")}</h1>
        {confirmedLink ? <Link href={DETOX_REMINDERS} className={styles.primary}>{t("open")} <ArrowRight size={16} /></Link> : <>
          <p>{t(verifyLink ? "verCopy" : "unsubscribeCopy")}</p>
          <button type="button" disabled={!!busy} className={styles.primary} onClick={() => void act("link", async () => {
            if (!link.token || link.token.length > 512) throw new MonitorError("invalidLink");
            await request({ action: link.kind, token: link.token });
            setConfirmedLink(true);
          })}>{busy ? spin : null}{t(verifyLink ? "confirm" : "unsubscribe")}</button>
          {noticeEl}
        </>}
      </section> : <>
        <div className={styles.heading}><div><h1>{t(watchlist ? "watchlistTab" : "remindersTab")}</h1><p>{t(watchlist ? "changesIntro" : "intro")}</p></div>
          {state?.holder && <div className={styles.identity}>
            <span title={state.holder}><Wallet size={14} aria-hidden="true" />{short(state.holder)}</span>
            <button disabled={!!busy} className={styles.textButton} onClick={() => void act("logout", async () => {
              await request({ action: "logout" }); await sync();
              setAddress(""); setLabel(""); setEmailInput(""); setAdding(false); setEditingReminder(null); setEditingEmail(false); setConfirmRemoval(null);
            })}>{t("disconnect")}</button>
          </div>}
        </div>
        {noticeEl}
        {!state ? <div className={styles.loading} role="status">{initialError ? <>
          {t("fail")} <button type="button" disabled={!!busy} onClick={() => void act("reload", sync)}>{t("retry")}</button>
        </> : <>{spin} {t("loading")}</>}</div>
        : !state.holder ? <section className={styles.gate}>
          <div className={styles.gateTop}>
            <div className={styles.gateIcon}><ShieldCheck size={20} aria-hidden="true" /></div>
            <div className={styles.gateBody}>
              <h2>{t("access")}</h2>
              <p>{t("watchLimit")}</p>
            </div>
          </div>
          <p className={styles.gateHint}>{t(phantomLink ? "phantomHint" : "proof")}</p>
          <div className={styles.gateActions}>
            {phantomLink ? <a className={styles.primary} href={phantomLink}><Wallet size={16} aria-hidden="true" />{t("openPhantom")}</a>
              : <button className={styles.primary} disabled={!!busy} type="button" onClick={() => void act("login", signIn)}>
              {busy === "login" ? spin : <Wallet size={16} aria-hidden="true" />}{t("connect")}
            </button>}
            <Link href="/wallet-detox" className={styles.textLink}>{t("readOnly")} <ChevronRight size={15} /></Link>
          </div>
        </section> : <div className={watchlist && viewMode === "deck" ? styles.layoutWide : styles.layout}>
          {watchlist ? <div className={styles.stackFlow}>
            <DetoxWatchlistSummary
              wallets={state.wallets}
              limit={state.limit}
              email={state.email}
              emailVerified={state.emailVerified}
              viewMode={viewMode}
              adding={adding}
              full={full}
              busy={busy}
              t={t}
              formatDate={date}
              onAddClick={() => {
                setAdding(true);
                setEditingReminder(null);
                setConfirmRemoval(null);
                setReminder(draftReminder(DEFAULT_REMINDER));
              }}
              onViewModeChange={setViewMode}
            />

            {full && <p className={styles.muted}>{t(state.limit === 2 ? "freeFull" : "full")}</p>}

            {adding && !full && <section className={styles.panel}>
              <form className={styles.addFormStandalone} onSubmit={e => {
                e.preventDefault();
                void act("add", async () => {
                  const { wallet } = await request<{ wallet: WalletRow }>({ action: "add-wallet", network, address: address.trim(), label: label.trim(), reminder: selectedReminder() });
                  setSelectedId(wallet.id);
                  setAddress(""); setLabel(""); setAdding(false); await sync();
                }, "saved");
              }}>
                <p>{t("addHelp")}</p>
                <label>{t("net")}<select value={network} onChange={e => setNetwork(e.target.value as Network)}>
                  {Object.entries(NETWORKS).map(([key, name]) => <option value={key} key={key}>{name}</option>)}
                </select></label>
                <label>{t("addr")}<input autoFocus required name="address" value={address} onChange={e => setAddress(e.target.value)}
                  maxLength={64} autoCapitalize="none" autoComplete="off" spellCheck={false} className={styles.mono} /></label>
                <label>{t("label")}<input value={label} onChange={e => setLabel(e.target.value)} maxLength={60} placeholder={t("labelExample")} /></label>
                <ReminderFields value={reminder} onChange={setReminder} t={t} disabled={!!busy} />
                <div className={styles.buttons}><button className={styles.primary} disabled={!!busy || !address.trim()} type="submit">
                  {busy === "add" && spin}{t("saveWallet")}</button><button type="button" className={styles.textButton} disabled={!!busy}
                  onClick={() => setAdding(false)}>{t("cancel")}</button></div>
              </form>
            </section>}

            {(selected || !adding) && <WalletChangesPanel
              wallets={state.wallets}
              selected={selected}
              onSelect={setSelectedId}
              networkLabel={networkName}
              emailVerified={state.emailVerified}
              busy={busy}
              error={notice?.changeWalletId && notice.changeWalletId === selected?.id ? notice.key : null}
              onRefresh={() => void act("reload", sync, undefined, selected?.id)}
              onCheck={id => void act("check-changes:" + id, async () => {
                await request({ action: "check-changes", id });
                await sync();
              }, undefined, id)}
              onAlerts={(id, enabled) => void act("change-alerts:" + id, async () => {
                await request({ action: "change-alerts", id, enabled });
                await sync();
              }, undefined, id)}
            />}

            {selected && viewMode === "deck" ? (
              <DetoxWatchlistDeck
                wallets={state.wallets}
                selectedId={selected.id}
                onSelect={setSelectedId}
                t={t}
                formatDate={date}
                formatDuration={duration}
                networkLabel={networkName}
                busy={busy}
                editingId={editingReminder}
                confirmRemovalId={confirmRemoval}
                renderEditForm={renderEditReminderForm}
                renderRemoveConfirm={renderRemoveConfirmBox}
                onStartEdit={startEditReminder}
                onStartRemove={startConfirmRemove}
              />
            ) : state.wallets.length > 0 ? <section className={styles.panel}>
              <ul className={styles.list}>{state.wallets.map(w => <li key={w.id}>
                <div className={styles.walletHead}><div>
                  <p className={styles.walletName}>{w.label || short(w.address)} <span>{NETWORKS[w.network] ?? w.network}</span></p>
                  {w.paused && <p className={styles.muted}>{t("paused")}</p>}
                  <Link className={styles.address} href={walletDetoxHref(w)}>{w.address}</Link>
                </div>
                <div className={styles.walletActions}>
                  {!w.paused && w.reviewedAt === null && editingReminder !== w.id && <button type="button" disabled={!!busy} className={styles.textButton} onClick={() => startEditReminder(w)}>{t("editReminder")}</button>}
                  {confirmRemoval !== w.id && <button type="button" disabled={!!busy} className={styles.textButton} onClick={() => startConfirmRemove(w)}>{t("remove")}</button>}
                </div></div>
                <div className={styles.walletDetails}>
                  <span>{t("recorded")} <strong>{w.permissionCount}</strong></span>
                  <span>{t(w.reviewedAt ? "reviewed" : "due")} <strong><time dateTime={new Date(w.reviewedAt ?? w.dueAt).toISOString()}>{date(w.reviewedAt ?? w.dueAt)}</time></strong></span>
                  <span>{duration(w.reminder)} · {t(scopeLabel(w.reminder.scope))}</span>
                </div>
                <details className={styles.findings}>
                  <summary>{t(w.reviewedAt ? "active" : "baseline")} · {w.activeCount ?? w.permissionCount}</summary>
                  {w.permissions.length > 0
                    ? <ul>{w.permissions.map(p => <li key={p.key}>{p.label}</li>)}</ul>
                    : <p>{t(w.reviewedAt ? "noneAtReview" : "noRecords")}</p>}
                </details>
                {renderEditReminderForm(w)}
                {renderRemoveConfirmBox(w)}
              </li>)}</ul>
            </section> : null}
            {hasPending && <Link href={DETOX_REMINDERS} className={styles.panelLink}><Bell size={15} aria-hidden="true" />{t("mailTitle")}<ChevronRight size={15} aria-hidden="true" /></Link>}
          </div> :
          <div className={styles.stackFlow}>
            <DetoxRemindersScheduleStack
              wallets={state.wallets}
              email={state.email}
              emailVerified={state.emailVerified}
              t={t}
              formatDate={date}
              formatDuration={duration}
              networkLabel={networkName}
              busy={busy}
              editingId={editingReminder}
              confirmRemovalId={confirmRemoval}
              renderEditForm={renderEditReminderForm}
              renderRemoveConfirm={renderRemoveConfirmBox}
              onStartEdit={startEditReminder}
              onStartRemove={startConfirmRemove}
            />
            <section className={styles.panel} aria-labelledby="email-reminders"><div className={styles.mailHead}><Bell size={19} aria-hidden="true" /><h2 id="email-reminders" tabIndex={-1}>{t("mailTitle")}</h2></div>
              <p className={styles.muted}>{t("mailIntro")}</p>
              <p className={styles.muted}>{t("mailExploit")}</p>
              {!hasPending && <p className={styles.muted}>{t("walletNeeded")}</p>}
              <Link href={DETOX_WATCHLIST} className={styles.textLink}>{t("watchlistTab")} <ChevronRight size={15} aria-hidden="true" /></Link>
              {state.deliveryUnconfirmed && <p className={styles.danger}>{t("deliveryUnknown")}</p>}
              {state.email && <div className={styles.mailStatus}><strong>{state.email}</strong>
                <span>{state.emailVerified && <Check size={14} aria-hidden="true" />}{t(state.emailVerified ? "verified" : "pending")}</span></div>}
              {(!state.email && hasPending) || editingEmail ? <form className={styles.emailForm} onSubmit={e => {
                e.preventDefault(); void act("email", () => enrollEmail(emailInput.trim()));
              }}>
                <label>{t("email")}<input name="email" type="email" autoComplete="email" required disabled={!hasPending} maxLength={254} value={emailInput} onChange={e => setEmailInput(e.target.value)} /></label>
                <div className={styles.buttons}><button type="submit" disabled={!!busy || !hasPending} className={styles.secondary}>{busy === "email" && spin}{t("verify")}</button>
                  {editingEmail && <button type="button" disabled={!!busy} className={styles.textButton} onClick={() => setEditingEmail(false)}>{t("cancel")}</button>}</div>
              </form> : state.email && <div className={styles.buttons}>
                {!state.emailVerified && <button type="button" className={styles.secondary} disabled={!!busy || !hasPending} onClick={() => {
                  const email = state.email;
                  if (email) void act("resend", () => enrollEmail(email));
                }}>{t("resend")}</button>}
                <button type="button" disabled={!!busy || !hasPending} className={styles.textButton} onClick={() => { setEmailInput(state.email ?? ""); setEditingEmail(true); }}>{t("changeEmail")}</button>
                <button type="button" disabled={!!busy} className={styles.textButton} onClick={() => setConfirmRemoval("email")}>{t("off")}</button>
              </div>}
              {confirmRemoval === "email" && <div className={styles.confirm}><span>{t("offConfirm")}</span><div className={styles.buttons}>
                <button type="button" disabled={!!busy} className={styles.secondary} onClick={() => void act("off", async () => {
                  await request({ action: "remove-email" }); setConfirmRemoval(null); setEmailInput(""); setEditingEmail(false); await sync();
                }, "stopped")}>{t("off")}</button><button type="button" className={styles.textButton} disabled={!!busy} onClick={() => setConfirmRemoval(null)}>{t("cancel")}</button>
              </div></div>}
              <Link className={styles.privacy} href="/privacy">{t("privacy")}</Link>
            </section>
          </div>}
        </div>}
      </>}
    </main>
  </WalletDetoxShell>;
}
