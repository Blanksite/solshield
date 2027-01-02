import { analyze, linesOf, sensitive, redact, combine, signals, highConcern } from "./core.mjs";
import { draw } from "./art.mjs";

import { copy } from "./copy.mjs";
const $ = (id) => document.getElementById(id);
const chat = $("chat"),
  modal = $("modal");
const offline = location.protocol === "file:" || document.documentElement.hasAttribute("data-offline");
const preferenceKey = "solshield_site_language";
const supported = (code) => typeof code === "string" && Object.hasOwn(copy, code);
function preference() {
  if (!offline) {
    try {
      const value = document.cookie
        .split("; ")
        .find((item) => item.startsWith(preferenceKey + "="))
        ?.split("=")[1];
      if (supported(value)) return value;
    } catch {
      /* Storage may be blocked. */
    }
    try {
      const value = localStorage.getItem(preferenceKey);
      if (supported(value)) return value;
    } catch {
      /* Use English on a fresh visit. */
    }
  }
  return "en";
}
function remember(code) {
  if (offline) return;
  // Only the language code is persisted. Never persist messages or findings.
  try {
    localStorage.setItem(preferenceKey, code);
  } catch {
    /* Session only. */
  }
  try {
    document.cookie =
      preferenceKey +
      "=" +
      code +
      "; Path=/; SameSite=Lax; Max-Age=31536000" +
      (location.protocol === "https:" ? "; Secure" : "");
  } catch {
    /* Session only. */
  }
}
let language = preference(),
  useAI = false,
  sample = null,
  report = null,
  active = null,
  timer;
const t = (key) => copy[language][key];
function node(name, content, parent, cls) {
  const child = document.createElement(name);
  if (cls) child.className = cls;
  child.textContent = content;
  parent.append(child);
  return child;
}
function selectAI(value) {
  useAI = value;
  $("local").setAttribute("aria-pressed", String(!value));
  $("ai").setAttribute("aria-pressed", String(value));
  $("hint").textContent = t(value ? "aiHint" : "hint");
  $("check").querySelector("span").textContent = t(value ? "review" : "check");
}
function update() {
  $("count").textContent = chat.value.length + " / 4000";
  $("pasteBtn").hidden = !!chat.value;
  $("clear").hidden = !chat.value;
  $("error").hidden = true;
}
function notify(key) {
  $("error").dataset.key = key;
  $("error").textContent = t(key);
  $("error").hidden = false;
  chat.focus();
}
function setLang() {
  document.documentElement.lang = language;
  document.querySelectorAll("[data-t]").forEach((el) => (el.textContent = t(el.dataset.t)));
  $("lang").value = language;
  $("current-lang").textContent = language.toUpperCase();
  $("lang").setAttribute("aria-label", t("language"));
  $("modes").setAttribute("aria-label", t("mode"));
  $("about").setAttribute("aria-label", t("privacy"));
  $("close").setAttribute("aria-label", t("close"));
  chat.placeholder = t("placeholder");
  if (sample !== null && !report?.ai) {
    chat.value = copy[language].examples[sample];
    if (report) {
      const lines = linesOf(chat.value);
      report = { lines, hits: analyze(lines), ai: false };
    }
  }
  selectAI(useAI);
  const error = $("error").hidden ? null : $("error").dataset.key;
  update();
  if (error) {
    $("error").textContent = t(error);
    $("error").hidden = false;
  }
  if (report) display(false);
}
function closeDialog() {
  active?.abort();
  active = null;
  modal.close();
  $("preview").textContent = "";
  $("confirm").onclick = null;
  $("progress").hidden = true;
}
function dialog(title, parts, ok, callback, preview) {
  $("detail").replaceChildren();
  $("title").textContent = t(title);
  for (const part of parts) node("p", t(part), $("detail"));
  $("preview").hidden = !preview;
  $("preview").textContent = preview || "";
  $("confirm").hidden = !ok;
  $("confirm").disabled = false;
  $("cancel").textContent = t(ok ? "cancel" : "close");
  $("confirm").textContent = ok ? t(ok) : "";
  $("confirm").onclick = callback || null;
  $("progress").hidden = true;
  if (!modal.open) modal.showModal();
}
function info() {
  dialog("how", ["localInfo", "privateInfo", offline ? "offline" : "scope", "limit"]);
}
function showEditor() {
  $("results").hidden = true;
  document.body.classList.remove("report-mode");
  $("editor").hidden = $("intro").hidden = false;
  $("evidence").replaceChildren();
  report = null;
  update();
}
function reset() {
  pendingPaste = null;
  closeDialog();
  sample = null;
  chat.value = "";
  selectAI(false);
  showEditor();
}
function display(focus = true) {
  const { hits, lines, ai } = report;
  $("editor").hidden = $("intro").hidden = true;
  document.body.classList.add("report-mode");
  $("results").hidden = false;
  $("mode").textContent = t(ai ? "aiTitle" : "localTitle");
  $("verdict").textContent = t(!hits.length ? "clearTitle" : highConcern(hits) ? "strong" : "cautionTitle");
  const has = (id) => hits.some((hit) => hit.id === id);
  const love = has("affection") && !has("secrets") && !has("wallet");
  const priority = hits.length ? signals[love ? "affection" : hits[0].id][language] : null;
  $("advice").textContent = priority ? priority[2] : t("neutral");
  const fee =
    has("money") &&
    /(?:upfront fee|biaya aktivasi|biaya admin|biaya awal|untuk mencairkan|fee to unlock|biaya pendaftaran|activeringskosten|vooraf betalen|frais d[’']activation|frais de dossier)/i.test(
      lines.join(" "),
    );
  if (fee && !has("secrets")) $("advice").textContent = t("feeAdvice");
  if (love && has("money")) $("advice").textContent = t("loveAdvice");
  $("found").textContent = t("found") + " (" + hits.length + ")";
  $("evidence").replaceChildren();
  for (const { id, line, ai: extra } of hits) {
    const [name, why] = signals[id][language];
    const part = node("article", "", $("evidence"), "finding");
    node("strong", name, part);
    if (extra) node("small", "Venice AI", part);
    const quote = node("blockquote", redact(lines[line]), part);
    quote.dir = "auto";
    node("p", why, part);
  }
  $("reply").textContent = priority ? priority[3] : t("generic");
  if (love && has("money")) $("reply").textContent = t("loveReply");
  $("copyBtn").querySelector("span").textContent = t("copy");
  $("deeper").hidden = ai || offline;
  if (focus) {
    $("verdict").focus({ preventScroll: true });
    scrollTo(0, 0);
  }
}
function localCheck(lines) {
  report = { hits: analyze(lines), lines, ai: false };
  display();
}
async function runAI(lines, masked) {
  const controller = new AbortController();
  active = controller;
  const { signal } = controller;
  const timeout = setTimeout(() => controller.abort(), 85000);
  $("confirm").disabled = true;
  $("progress").hidden = false;
  $("progress").textContent = t("verifying");
  try {
    const { analyzePrivate } = await import("/bisik-assets/venice.js");
    signal.throwIfAborted();
    const answer = await analyzePrivate(masked, signal, () => {
      $("progress").textContent = t("sending");
    });
    signal.throwIfAborted();
    if (active !== controller) return;
    if (!Array.isArray(answer) || answer.some((h) => !h || h.line >= lines.length))
      throw Error("Invalid response");
    report = { hits: combine(analyze(lines), answer), lines, ai: true };
    closeDialog();
    display();
  } catch {
    if (active !== controller) return;
    active = null;
    dialog("venice", ["unavailable"], "localNow", () => {
      closeDialog();
      selectAI(false);
      localCheck(lines);
    });
  } finally {
    clearTimeout(timeout);
  }
}
function check(ai) {
  const lines = linesOf(chat.value);
  if (!lines.length || !chat.value.replace(/[\s\u200B-\u200F\uFEFF]/g, "")) return notify("empty");
  if (chat.value.length > 4000) return notify("long");
  if (!ai) return localCheck(lines);
  if (offline) return dialog("venice", ["offline"]);
  if (sensitive(chat.value) || lines.length > 100) {
    dialog("consent", [lines.length > 100 ? "many" : "secret"]);
    return;
  }
  const masked = lines.map(redact);
  dialog("consent", ["scope", "redact"], "encrypt", () => runAI(lines, masked), masked.join("\n"));
}
$("about").onclick = $("how").onclick = info;
$("cancel").onclick = $("close").onclick = closeDialog;
modal.oncancel = (e) => {
  e.preventDefault();
  closeDialog();
};
function switchLanguage(next) {
  if (!supported(next) || language === next) return;
  // A review dialog always refers to the exact text approved in that language.
  if (modal.open) closeDialog();
  language = next;
  setLang();
}
$("lang").onchange = (event) => {
  const next = event.target.value;
  if (!supported(next)) return;
  remember(next);
  switchLanguage(next);
};
if (!offline) {
  window.addEventListener("storage", (event) => {
    if (event.key === preferenceKey) switchLanguage(event.newValue ?? "en");
  });
  document.addEventListener("solshield:preferencechange", (event) => switchLanguage(event.detail));
}
$("local").onclick = () => selectAI(false);
$("ai").onclick = () => (offline ? dialog("venice", ["offline"]) : selectAI(true));
$("check").onclick = () => check(useAI);
$("clear").onclick = () => {
  reset();
  chat.focus();
};
$("reset").onclick = () => {
  reset();
  scrollTo(0, 0);
};
$("edit").onclick = () => {
  showEditor();
  chat.focus();
};
$("deeper").onclick = () => {
  selectAI(true);
  check(true);
};
chat.oninput = () => {
  sample = null;
  update();
};
$("pasteBtn").onclick = async () => {
  const current = {};
  pendingPaste = current;
  try {
    const text = await navigator.clipboard.readText();
    if (current !== pendingPaste || chat.value || report || modal.open) return;
    chat.value = text;
    sample = null;
    update();
    chat.focus();
    if (text.length > 4000) notify("long");
  } catch {
    if (current === pendingPaste) notify("manual");
  }
};
let pendingPaste;
$("copyBtn").onclick = async () => {
  const label = $("copyBtn").querySelector("span");
  try {
    await navigator.clipboard.writeText($("reply").textContent);
    label.textContent = t("copied");
  } catch {
    label.textContent = t("manualCopy");
  }
  clearTimeout(timer);
  timer = setTimeout(() => (label.textContent = t("copy")), 2600);
};
for (const btn of document.querySelectorAll("[data-eg]"))
  btn.onclick = () => {
    const insert = () => {
      closeDialog();
      sample = Number(btn.dataset.eg);
      chat.value = copy[language].examples[sample];
      update();
      chat.scrollTop = 0;
    };
    if (chat.value && sample === null) dialog("replace", ["useExample"], "yes", insert);
    else insert();
  };
window.addEventListener("pagehide", () => {
  pendingPaste = null;
  reset();
});
window.addEventListener("pageshow", (e) => {
  if (e.persisted) {
    reset();
    if (!offline) switchLanguage(preference());
  }
});
draw(document.querySelector("canvas"));
chat.value = "";
setLang();
