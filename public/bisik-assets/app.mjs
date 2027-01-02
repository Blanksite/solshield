import { analyze, linesOf, sensitive, redact, combine, signals, highConcern } from "./core.mjs";
import { draw } from "./art.mjs";

const ui = {
  privacy: ["Privasi", "Privacy"],
  heading: ["Ada yang terasa", "Does this chat feel"],
  accent: ["janggal?", "off?"],
  intro: [
    "Tempel chat yang bikin kamu ragu. Bisik bantu mengenali tekanan dan tanda penipuan sebelum kamu membalas.",
    "Paste a message you’re unsure about. Bisik helps you spot pressure and scam tactics before you reply.",
  ],
  label: ["Isi percakapan", "Conversation"],
  paste: ["Tempel", "Paste"],
  delete: ["Hapus", "Clear"],
  placeholder: ["Tulis atau tempel pesan di sini…", "Type or paste a message here…"],
  caution: ["Samarkan nama, kode, dan data pribadi.", "Remove names, codes and personal details."],
  local: ["Lokal", "Local"],
  check: ["Cek percakapan", "Check conversation"],
  review: ["Tinjau sebelum kirim", "Review before sending"],
  hint: ["Chat tetap di perangkatmu. Tanpa riwayat.", "Your chat stays on this device. No history."],
  aiHint: [
    "Tinjau teks dulu. Hanya versi terenkripsi yang dikirim.",
    "Review the text first. Only encrypted content is sent.",
  ],
  try: ["Coba contoh", "Try an example"],
  admin: ["Admin palsu", "Fake support"],
  love: ["Modus cinta", "Romance"],
  work: ["Lowongan", "Job offer"],
  how: ["Cara kerja Bisik", "How Bisik works"],
  close: ["Tutup", "Close"],
  cancel: ["Batal", "Cancel"],
  empty: ["Tulis pesan atau pilih salah satu contoh dulu.", "Enter a message or choose an example first."],
  long: [
    "Pesan terlalu panjang. Pilih bagian penting saja, maksimal 4.000 karakter.",
    "Choose a shorter excerpt of up to 4,000 characters.",
  ],
  manual: [
    "Tekan lama di kolom chat atau gunakan Ctrl / ⌘ + V untuk menempel.",
    "Long press the box or use Ctrl / ⌘ + V to paste.",
  ],
  localTitle: ["Cek lokal", "Local check"],
  aiTitle: ["Cek lokal + Venice AI", "Local check + Venice AI"],
  strong: ["Tunda dulu, jangan buru-buru.", "Pause before you act."],
  cautionTitle: ["Ada yang perlu dicek.", "Worth a closer look."],
  clearTitle: ["Belum terlihat pola yang jelas.", "No clear pattern found."],
  neutral: [
    "Hasil ini belum memastikan pesannya aman. Kalau masih ragu, tanya orang yang kamu percaya sebelum membalas.",
    "This doesn’t mean the message is safe. If you’re unsure, check with someone you trust before replying.",
  ],
  found: ["Hal yang perlu diperhatikan", "What stood out"],
  edit: ["Edit chat", "Edit chat"],
  reply: ["Contoh balasan", "Suggested reply"],
  copy: ["Salin", "Copy"],
  copied: ["Tersalin", "Copied"],
  manualCopy: ["Pilih teks untuk menyalin", "Select text to copy"],
  generic: ["Aku perlu waktu untuk mengeceknya dulu.", "I need some time to check this first."],
  reset: ["Hapus & mulai lagi", "Clear and start over"],
  deeper: ["Tinjau dengan Venice AI", "Review with Venice AI"],
  limit: [
    "Bisik bisa keliru dan tidak memverifikasi pengirim. Kamu juga boleh memilih untuk tidak membalas.",
    "Bisik can miss context and can’t verify the sender. You can always choose not to reply.",
  ],
  localInfo: [
    "Mode lokal mencari sembilan pola dalam bahasa Indonesia dan Inggris langsung di browser. Konteks, candaan, dan kutipan bisa mengubah makna.",
    "Local mode checks for nine patterns in English and Indonesian in your browser. Quotes, jokes and missing context can change the meaning.",
  ],
  privateInfo: [
    "Bisik tidak menyimpan riwayat atau menghubungkan dompet. Tombol hapus membersihkan sesi ini. Clipboard dan ekstensi browser berada di luar kendali Bisik.",
    "Bisik keeps no chat history and never connects to a wallet. Clear resets this session. Your clipboard and extensions are outside Bisik’s control.",
  ],
  offline: [
    "File ini hanya mendukung cek lokal. Mode Venice AI membutuhkan layanan SolShield yang sudah dikonfigurasi. Tidak ada chat yang dikirim.",
    "This file supports local checks only. Venice AI requires a configured SolShield service. No message was sent.",
  ],
  consent: ["Tinjau teks untuk Venice AI", "Review text for Venice AI"],
  encrypt: ["Enkripsi & kirim", "Encrypt and send"],
  scope: [
    "Browser memeriksa bukti lingkungan komputasi Venice lalu mengenkripsi teks sebelum diteruskan lewat SolShield. Model membaca teks di dalam lingkungan terverifikasi. Intel dan NVIDIA dapat dihubungi untuk verifikasi. Waktu dan ukuran permintaan tetap terlihat.",
    "Your browser verifies the computing environment, then encrypts text before relaying it through SolShield. The model reads it in the verified environment. Verification may contact Intel and NVIDIA. Request timing and size remain visible.",
  ],
  redact: [
    "Penyamaran otomatis bisa melewatkan data pribadi. Pastikan cuplikan di bawah ini sudah aman untuk dikirim. Batalkan untuk mengedit.",
    "Automatic masking can miss personal data. Check the excerpt below for anything private. Cancel to make changes.",
  ],
  secret: [
    "Sepertinya ada kode rahasia atau kata pemulihan. Hapus atau samarkan dulu sebelum memakai Venice AI.",
    "This looks like a code or recovery phrase. Remove sensitive details before using Venice AI.",
  ],
  venice: ["Venice AI", "Venice AI"],
  unavailable: [
    "Venice AI belum tersedia atau verifikasi gagal. Bisik tidak pernah beralih ke pengiriman teks biasa. Kamu tetap bisa memakai cek lokal.",
    "Venice AI is unavailable or verification failed. Bisik never falls back to sending plain text. Local checks still work.",
  ],
  verifying: ["Memeriksa lingkungan Venice AI…", "Verifying the Venice AI environment…"],
  sending: ["Mengirim teks terenkripsi dan memeriksa hasil…", "Sending encrypted text and verifying the result…"],
  localNow: ["Cek lokal saja", "Check locally"],
  many: ["Pilih maksimal 100 potongan kalimat untuk mode AI.", "Choose up to 100 sentences for AI mode."],
  replace: ["Ganti pesanmu dengan contoh?", "Replace your text with this example?"],
  yes: ["Ganti", "Replace"],
  useExample: ["Pesan yang sudah ditulis akan dihapus.", "This will clear the text you entered."],
};
const examples = [
  [
    "Halo, saya admin resmi Solana. Akun kamu akan diblokir dalam 10 menit.\nKlik link ini dan hubungkan wallet untuk verifikasi.\nKirim seed phrase lewat sini supaya kami bisa bantu.",
    "I’m from official support. Your account will be suspended in 10 minutes.\nClick this link and connect your wallet.\nSend your recovery phrase here so we can help.",
  ],
  [
    "Sayang, kalau kamu benar-benar percaya aku, bantu aku sekali ini.\nTransfer 2 SOL sekarang, nanti aku ganti.\nJangan bilang siapa-siapa dulu ya.",
    "If you really love me, please help me just this once.\nSend 2 SOL right now. I’ll pay you back.\nDon’t tell anyone about this.",
  ],
  [
    "Selamat, kamu lolos kerja remote!\nBayar biaya aktivasi Rp150.000 untuk mulai tugas pertama.\nKesempatan terakhir hari ini.",
    "Congratulations, you got the remote job!\nPay an upfront fee of $15 to unlock your first task.\nThis is your last chance today.",
  ],
];
const $ = (id) => document.getElementById(id);
const chat = $("chat"),
  modal = $("modal");
const offline = location.protocol === "file:" || document.documentElement.hasAttribute("data-offline");
let language = 0,
  useAI = false,
  sample = null,
  report = null,
  active = null,
  timer;
const t = (key) => ui[key][language];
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
  $("error").textContent = t(key);
  $("error").hidden = false;
  chat.focus();
}
function setLang() {
  document.documentElement.lang = language ? "en" : "id";
  document.querySelectorAll("[data-t]").forEach((el) => (el.textContent = t(el.dataset.t)));
  $("lang").textContent = language ? "ID" : "EN";
  $("lang").setAttribute("aria-label", language ? "Ganti ke Indonesia" : "Switch to English");
  $("about").setAttribute("aria-label", t("privacy"));
  $("close").setAttribute("aria-label", t("close"));
  chat.placeholder = t("placeholder");
  if (sample !== null && !report) chat.value = examples[sample][language];
  selectAI(useAI);
  update();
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
    /(?:upfront fee|biaya aktivasi|biaya admin|biaya awal|untuk mencairkan|fee to unlock|biaya pendaftaran)/i.test(
      lines.join(" "),
    );
  if (fee && !has("secrets"))
    $("advice").textContent = language
      ? "Pause the payment. Check with the company independently before paying a fee to start work or withdraw funds."
      : "Tunda pembayaran. Hubungi perusahaan lewat kontak resmi yang kamu cari sendiri untuk mengecek biaya di muka.";
  if (love && has("money"))
    $("advice").textContent = language
      ? "Hold off on the payment. You don’t owe anyone money to prove your feelings. Talk to someone you trust first."
      : "Tunda transfer. Kamu tidak perlu mengirim uang untuk membuktikan rasa sayang. Ceritakan ke orang yang kamu percaya dulu.";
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
  if (love && has("money"))
    $("reply").textContent = language
      ? "I care about you, but I’m not sending money. I need some time to think."
      : "Aku peduli sama kamu, tapi aku tidak akan transfer uang. Aku butuh waktu untuk berpikir.";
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
$("lang").onclick = () => {
  language = 1 - language;
  setLang();
};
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
      chat.value = examples[sample][language];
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
  if (e.persisted) reset();
});
draw(document.querySelector("canvas"));
chat.value = "";
setLang();
