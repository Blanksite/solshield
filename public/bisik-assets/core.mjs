// One vocabulary for both modes. Only local, curated text ever reaches the UI.
export const signals = {
  secrets: [
    [
      "Permintaan akses rahasia",
      "Kata pemulihan atau kode sekali pakai bisa memberi orang lain akses ke akunmu.",
      "Jangan bagikan kode atau kata pemulihan. Buka dukungan resmi lewat aplikasi yang biasa kamu pakai.",
      "Aku tidak membagikan kode atau kata pemulihan lewat chat.",
    ],
    [
      "A request for secrets",
      "A recovery phrase or one-time code can give someone access to your account.",
      "Keep codes and recovery words private. Open support through the app you normally use.",
      "I don’t share codes or recovery words in chat.",
    ],
  ],
  money: [
    [
      "Diminta mengirim uang",
      "Permintaan transfer lewat chat perlu dicek ulang, terutama kalau kamu belum tahu siapa penerimanya.",
      "Tunda transfer. Konfirmasi permintaan lewat kontak yang kamu kenal dan periksa tujuan pembayarannya.",
      "Aku belum akan transfer. Aku perlu cek dulu siapa penerimanya.",
    ],
    [
      "A payment request",
      "A request to send money warrants a second check, especially if you don’t know who receives it.",
      "Pause the transfer. Verify the request and the recipient through an independent channel.",
      "I’ll hold off until I’ve checked who the payment goes to.",
    ],
  ],
  wallet: [
    [
      "Diminta menghubungkan dompet",
      "Persetujuan dari dompet bisa memberi akses ke aset. Pesan ini belum membuktikan siapa yang meminta izin.",
      "Tutup permintaan tanda tangan. Buka layanan dari alamat yang sudah kamu percaya dan cek izinnya.",
      "Aku akan cek langsung lewat aplikasi. Aku tidak akan tanda tangan dari tautan ini.",
    ],
    [
      "A wallet connection or signature",
      "Wallet approvals can grant access to assets. This message does not establish who is asking.",
      "Dismiss the signature request. Open the service from a known address and review the permissions.",
      "I’ll check in the app. I won’t sign from this link.",
    ],
  ],
  affection: [
    [
      "Perasaan dijadikan syarat",
      "Mengaitkan rasa sayang atau kepercayaan dengan kepatuhan bisa membuatmu merasa bersalah saat menolak.",
      "Ambil jeda dan ceritakan ke orang yang kamu percaya. Kamu berhak menolak tanpa membuktikan apa pun.",
      "Aku butuh waktu. Aku tidak perlu membuktikan perasaanku dengan menuruti permintaan ini.",
    ],
    [
      "Affection used as leverage",
      "Making trust or love conditional on compliance can make it hard to say no.",
      "Step away and talk to someone you trust. You can decline without having to prove anything.",
      "I need time. I don’t have to prove how I feel by doing this.",
    ],
  ],
  isolation: [
    [
      "Diminta merahasiakan",
      "Kalau kamu diminta diam, kesempatan untuk mendapat pendapat kedua ikut berkurang.",
      "Hubungi orang yang kamu percaya di luar chat ini sebelum memutuskan.",
      "Aku akan minta pendapat orang lain dulu.",
    ],
    [
      "Pressure to keep quiet",
      "Secrecy makes it harder to get a second opinion.",
      "Speak to someone you trust outside this conversation before deciding.",
      "I’m getting a second opinion before deciding.",
    ],
  ],
  authority: [
    [
      "Mengaku pihak resmi",
      "Nama dan jabatan di chat mudah ditiru. Bisik tidak bisa memastikan identitas pengirim.",
      "Hubungi dukungan dari aplikasi resmi. Hindari nomor atau tautan yang diberikan pengirim.",
      "Aku akan menghubungi tim resmi lewat aplikasi.",
    ],
    [
      "Claiming authority",
      "Names and titles can be copied. Bisik can’t verify who sent the message.",
      "Contact support from the official app. Avoid numbers and links supplied in the message.",
      "I’ll contact the official team through the app.",
    ],
  ],
  promise: [
    [
      "Menjanjikan untung pasti",
      "Klaim tanpa risiko bisa membuatmu mengabaikan hal yang belum bisa diperiksa.",
      "Tahan dulu pembayaran dan periksa sumber klaimnya secara terpisah.",
      "Aku ingin memeriksa klaim itu dulu sebelum memutuskan.",
    ],
    [
      "Promising certain returns",
      "A claim of zero risk can distract you from facts you haven’t verified.",
      "Hold off on payments and verify the claims independently.",
      "I’d like to check those claims before making a decision.",
    ],
  ],
  urgency: [
    [
      "Diburu waktu",
      "Batas waktu atau ancaman akun diblokir bisa membuatmu bertindak sebelum sempat mengecek.",
      "Ambil jeda. Buka sendiri aplikasi resmi untuk memeriksa apakah ada pemberitahuan yang sama.",
      "Aku akan cek sendiri dulu sebelum memutuskan.",
    ],
    [
      "Time pressure",
      "A deadline or threat of suspension can push you to act before checking.",
      "Take a break. Open the official app yourself to see if the same notice appears there.",
      "I’ll check this independently before I decide.",
    ],
  ],
  link: [
    [
      "Diarahkan ke tautan",
      "Alamat yang dikirim lewat chat bisa mengarah ke halaman tiruan. Bisik tidak membuka atau memindai tautan.",
      "Buka aplikasi atau situs lewat penanda yang sudah kamu kenal.",
      "Aku akan buka aplikasinya sendiri.",
    ],
    [
      "Directed to a link",
      "Links can lead to lookalike pages. Bisik doesn’t open or scan links.",
      "Use your own bookmark or open the app directly.",
      "I’ll open the app myself.",
    ],
  ],
};
const rules = {
  secrets:
    /\b(?:seed phrase|recovery (?:words?|phrase|code)|private key|secret key|otp|one.time (?:code|password)|kode (?:verifikasi|otp|pemulihan)|(?:12|24) (?:words|kata)|frasa pemulihan|password|kata sandi)\b/i,
  money:
    /\b(?:(?:kirim(?:kan)?|transfer|tf|send|pay|bayar|setor|top ?up|deposit|topup|wire)\s+(?:\S+\s+){0,4}(?:[$€£]?[\d.,]+|rp[\d.,]*\b|sol\b|usdt?c?\b|uang|dana|fee|biaya|pajak|deposit|jaminan|money|funds|crypto|btc|eth)\b|(?:biaya|fee|deposit|pajak|bayar|payment|bayaran) (?:admin|awal|aktivasi|dulu|pertama|di muka|verifikasi|to (?:unlock|release|withdraw)|untuk (?:mencairkan|menarik))|upfront (?:fee|payment)|(?:transfer|deposit|setor|top ?up)\s*(?:rp\.?\s*)?\d)/i,
  wallet:
    /\b(?:connect|sync|validate|verify|hubungkan|sambungkan|koneksikan|sinkronkan|verifikasi|import)\b.{0,30}\b(?:wallet|dompet)|\b(?:sign|approve|tanda tangani|tanda tangan|setujui|konfirmasi)\b.{0,25}\b(?:transaction|transaksi|izin|approval|message|pesan|permit|signature)\b/i,
  affection:
    /\b(?:(?:kalau|kalo|kl|jika|if)\b.{0,38}(?:sayang|cinta|peduli|percaya|love me|trust me|care about me)|(?:buktikan|buktiin|prove)\b.{0,30}(?:cinta|sayang|percaya|love|trust)|demi hubungan kita|don.t you trust me|you owe me|masa (?:kamu )?(?:nggak |ga |gak )?percaya (?:aku|sama aku))\b/i,
  isolation:
    /\b(?:(?:jangan|jgn|ga usah|gak usah|nggak usah)\b.{0,20}(?:bilang|kasih tau|kasih tahu|cerita|tanya|bahas|lapor|beri tahu|beritahu|sebar)|rahasia(?:kan)? (?:ini|kita|ya|aja)|kita berdua aja|don.t (?:tell|ask|show|mention)|do not tell|tell (?:nobody|no one)|keep (?:it|this) (?:between us|secret|private|to yourself))\b/i,
  authority:
    /\b(?:(?:kami|saya|aku|gue|ini|dari|i.m|i am|we.re|we are|this is|from)\b.{0,26}\b(?:admin|cs|support|moderator|customer service|tim keamanan|security team|founder|staff|staf|helpdesk)|(?:admin|cs|support|staff|tim|akun) resmi|official (?:support|admin|staff|team))\b/i,
  promise:
    /\b(?:guaranteed (?:profit|returns?|income)|risk.free|no risk|tanpa risiko|tanpa resiko|(?:pasti|dijamin|jamin) (?:profit|cuan|untung|balik modal|aman)|profit (?:pasti|dijamin)|double your (?:money|crypto)|100% aman)\b/i,
  urgency:
    /\b(?:tinggal \d+ (?:menit|detik|jam)|(?:dalam|within|in) \d+ (?:menit|detik|minutes?|mins?|seconds?)|(?:akan |bakal |permanently )?(?:diblokir|dibekukan|ditangguhkan|suspended|frozen|locked out)|last chance|expires? (?:in|today|soon)|kesempatan terakhir|segera|buruan|cepetan|right now|immediately|asap|(?:bayar|kirim|transfer|klik|cek|deposit|claim|klaim|verifikasi|harus|cuma|hanya|wajib)\b.{0,35}(?:sekarang|hari ini|now|today)|(?:sekarang|now) (?:juga|or never)|hari ini (?:aja|saja))\b/i,
  link: /(?:https?:\/\/|www\.|\bt\.me\/|\b(?:klik|click|buka|open|visit|follow|kunjungi|tap|check)\b.{0,18}\b(?:here|di sini|disini|link|tautan|url|situs|website)\b)/i,
};
const caution =
  /\b(?:jangan(?: pernah)?|jgn|never|do not|don.t|tidak (?:pernah|akan)|won.t|no one should|beware|hindari|waspada|please avoid)\b/i;
const direct = new Set(["secrets", "money", "wallet"]);
export function linesOf(text) {
  return text
    .split(/\r?\n|(?<=[.!?。])\s+/u)
    .map((s) => s.trim())
    .filter(Boolean);
}
export function analyze(lines) {
  const hits = [];
  for (const [id, re] of Object.entries(rules)) {
    const line = lines.findIndex((raw) => {
      const s = raw
        .normalize("NFKC")
        .replace(/[\u200B-\u200F\uFEFF]/g, "")
        .replace(/\s+/g, " ");
      const match = re.exec(s);
      if (!match) return false;
      const prefix = s
        .slice(0, match.index)
        .split(/[,;]|\b(?:but|tapi|namun)\b/i)
        .at(-1);
      return id === "isolation" || !caution.test(prefix);
    });
    if (line >= 0) hits.push({ id, line });
  }
  return hits;
}
export function combine(local, ai) {
  if (!Array.isArray(ai) || ai.length > Object.keys(signals).length) throw Error("Invalid signals");
  const all = [...local];
  for (const h of ai) {
    if (!h || typeof h.id !== "string" || !Object.hasOwn(signals, h.id) || !Number.isInteger(h.line) || h.line < 0)
      throw Error("Invalid evidence");
    if (!all.some((x) => x.id === h.id)) all.push({ id: h.id, line: h.line, ai: true });
  }
  return all.sort((a, b) => Object.keys(signals).indexOf(a.id) - Object.keys(signals).indexOf(b.id));
}
export const highConcern = (hits) =>
  hits.some((h) => direct.has(h.id)) ||
  (hits.some((h) => h.id === "link") && hits.some((h) => ["urgency", "authority", "isolation"].includes(h.id)));

// A precaution, not a guarantee. The user can review the exact outgoing text.
export function sensitive(text) {
  if (
    text.split(/\r?\n/).some((line) => {
      const words = line.trim().split(/[ ,]+/);
      return [12, 15, 18, 21, 24].includes(words.length) && words.every((w) => /^[a-z]{3,9}$/i.test(w));
    })
  )
    return true;
  return /(?:\b(?:0x)?[0-9a-f]{64}\b|\b[1-9A-HJ-NP-Za-km-z]{80,90}\b|\[(?:\s*\d{1,3}\s*,){30,}|\b(?:seed phrase|private key|recovery phrase|secret key|password|kata sandi|frasa pemulihan)\s*(?:is |aku |saya |gue )?[:=]\s*\S+|\b(?:otp|pin|kode verifikasi|password|passcode)\D{0,16}\d{4,8}\b)/im.test(
    text,
  );
}
export function redact(s) {
  return s
    .replace(/(?:https?:\/\/|www\.|\bt\.me\/)\S+/gi, "[link]")
    .replace(/\S+@\S+\.\S+/g, "[email]")
    .replace(/@[\w.]+/g, "[user]")
    .replace(/\b(?:0x[0-9a-fA-F]{40}|[1-9A-HJ-NP-Za-km-z]{32,44})\b/g, "[address]")
    .replace(/\+?\d(?:[ .()-]*\d){3,}/g, "[number]");
}
