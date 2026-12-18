import type { PopupStateSnapshot, VerdictHistoryEntry } from "./types";
import { domainLabel, icons, escapeHtml } from "./guard-ui";

const el = (id: string) => document.getElementById(id)!;
const toggle = el("toggle-enabled") as HTMLButtonElement;
const clear = el("clear-history") as HTMLButtonElement;
const claimSwitch = el("toggle-claim-only") as HTMLButtonElement;

function historyRow(entry: VerdictHistoryEntry) {
  const held = entry.claimOnlyStatus === "mismatch" || entry.claimOnlyStatus === "unknown";
  const tone = held || entry.decision === "BLOCK" ? "bad" : entry.decision === "WARNING" ? "warn" : "good";
  const riskLabels = { bad: "High risk", warn: "Warning", good: "Low risk" };
  const verdict = held ? "Claim Only stopped" : `${riskLabels[tone]} · ${entry.riskScore}/99`;
  const action = entry.userAction !== "APPROVED" ? "Rejected"
    : entry.decision === "BLOCK" ? "Overridden" : "Allowed";
  const time = new Date(entry.timestamp);
  const shortTime = time.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return `<div class="history-item" data-tone="${tone}">
    <svg viewBox="0 0 24 24" class="icon" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icons[tone]}"/></svg>
    <strong dir="ltr">${escapeHtml(entry.hostname)}</strong>
    <span class="result">${escapeHtml(verdict)}</span>
    <span class="history-meta">${escapeHtml(entry.walletMethod)} · ${action}${!held && entry.timeoutUnverified ? " · Local only" : ""}</span>
    <time title="${escapeHtml(time.toLocaleString())}">${escapeHtml(shortTime)}</time>
    ${held ? `<p class="history-reason">${escapeHtml(entry.headline)}</p>` : ""}
  </div>`;
}

function render(snapshot: PopupStateSnapshot) {
  const { settings, history, activeTab } = snapshot;
  const domain = domainLabel(activeTab.domainEvaluation);
  toggle.textContent = settings.enabled ? "Active" : "Paused";
  toggle.setAttribute("aria-checked", String(settings.enabled));
  el("paused").hidden = settings.enabled;
  el("active-host").textContent = activeTab.hostname || "No active website";
  el("active-host").classList.toggle("long", (activeTab.hostname?.length ?? 0) > 24);
  el("domain-status-pill").textContent = domain.text;
  el("site").dataset.tone = domain.tone;
  el("symbol").setAttribute("d", icons[domain.tone]);

  const { tabId, origin, claimOnly } = activeTab;
  claimSwitch.setAttribute("aria-checked", String(claimOnly));
  claimSwitch.textContent = claimOnly ? (settings.enabled && origin ? "On" : "Paused") : "Off";
  claimSwitch.disabled = tabId === null || !origin || (!settings.enabled && !claimOnly);
  el("claim-scope").textContent = !origin ? "Open a website to use Claim Only."
    : settings.enabled ? "This tab only. Ends when you close the tab or turn it off."
    : claimOnly ? "Paused until you turn Browser Guard back on." : "Turn on Browser Guard to use Claim Only.";
  claimSwitch.onclick = () => void refresh({ type: "SOLSHIELD_SET_CLAIM_ONLY", tabId, origin, enabled: !claimOnly });

  el("network-badge").textContent = settings.network === "mainnet" ? "Solana mainnet" : "Solana devnet";
  try {
    el("endpoint-badge").textContent = "API · " + new URL(settings.apiBaseUrl).host;
  } catch {
    el("endpoint-badge").textContent = "Check API settings";
  }
  const p = activeTab.providerStatus;
  const groups = p ? [
    [p.legacyProvidersWrapped, "Solana legacy"],
    [p.walletStandardWrapped, "Wallet Standard"],
    [p.evmProvidersWrapped || [], "EVM"],
    [p.frozenProviders, "Limited coverage"],
  ] as const : [];
  const providers = groups.flatMap(([names, type]) => names.map(name =>
    `<div class="row provider${type === "Limited coverage" ? " limited" : ""}">${escapeHtml(name)}<span>${type}</span></div>`
  ));
  el("provider-chips").innerHTML = providers.join("") ||
    '<p class="muted">No Solana or EVM wallet detected on this tab.</p>';
  const older = history.slice(2);
  const recent = history.slice(0, 2).map(historyRow).join("");
  el("history-list").innerHTML = recent
    ? recent + (older.length ? `<details><summary>Older reviews (${older.length})</summary>${older.map(historyRow).join("")}</details>` : "")
    : '<p class="muted">Your last 20 requests will appear here on this device.</p>';
  clear.disabled = !history.length;
  el("content").hidden = el("connection").hidden = false;
  toggle.disabled = false;
}

// Always use the saved state. A failed read must never show an active guard.
async function refresh(change?: Record<string, unknown>) {
  toggle.disabled = clear.disabled = true;
  claimSwitch.disabled = true;
  el("notice").hidden = true;
  let failure = "";
  try {
    if (change) {
      const res = await chrome.runtime.sendMessage<{ ok: boolean; error?: string }>(change);
      if (!res?.ok) failure = res?.error || "Could not save changes.";
    }
    const res = await chrome.runtime.sendMessage<{ ok: boolean; snapshot?: PopupStateSnapshot }>({
      type: "SOLSHIELD_GET_POPUP_STATE",
    });
    if (!res?.ok || !res.snapshot) throw new Error();
    render(res.snapshot);
  } catch {
    el("content").hidden = el("connection").hidden = true;
    toggle.textContent = "Unavailable";
    toggle.setAttribute("aria-checked", "false");
    failure = "Could not read Browser Guard status.";
  }
  if (failure) {
    el("error-message").textContent = failure;
    el("notice").hidden = false;
  }
}

el("version-badge").textContent = "v" + chrome.runtime.getManifest().version;
toggle.onclick = () => void refresh({
  type: "SOLSHIELD_UPDATE_SETTINGS",
  settings: { enabled: toggle.getAttribute("aria-checked") !== "true" },
});
clear.onclick = () => void refresh({ type: "SOLSHIELD_CLEAR_HISTORY" });
el("retry").onclick = () => void refresh();
el("open-options").onclick = () => void chrome.runtime.openOptionsPage();
void refresh();
