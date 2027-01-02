// One vocabulary for both modes. Only local, curated text ever reaches the UI.
export const signals = {
  secrets: {
    en: [
      "A request for secrets",
      "A recovery phrase or one-time code can give someone access to your account.",
      "Keep codes and recovery words private. Open support through the app you normally use.",
      "I don’t share codes or recovery words in chat.",
    ],
    id: [
      "Permintaan akses rahasia",
      "Kata pemulihan atau kode sekali pakai bisa memberi orang lain akses ke akunmu.",
      "Jangan bagikan kode atau kata pemulihan. Buka dukungan resmi lewat aplikasi yang biasa kamu pakai.",
      "Aku tidak membagikan kode atau kata pemulihan lewat chat.",
    ],
    nl: [
      "Geheime gegevens gevraagd",
      "Met een herstelzin of eenmalige code kan iemand toegang krijgen tot je account.",
      "Houd codes en herstelwoorden geheim. Open de helpdesk via de app die je gewend bent.",
      "Ik deel geen codes of herstelwoorden via de chat.",
    ],
    fr: [
      "Demande de données confidentielles",
      "Une phrase de récupération ou un code à usage unique peut donner accès à votre compte.",
      "Gardez vos codes et votre phrase de récupération pour vous. Contactez l’assistance depuis votre application habituelle.",
      "Je ne partage ni code ni phrase de récupération par message.",
    ],
  },
  money: {
    en: [
      "A payment request",
      "A request to send money warrants a second check, especially if you don’t know who receives it.",
      "Pause the transfer. Verify the request and the recipient through an independent channel.",
      "I’ll hold off until I’ve checked who the payment goes to.",
    ],
    id: [
      "Diminta mengirim uang",
      "Permintaan transfer lewat chat perlu dicek ulang, terutama kalau kamu belum tahu siapa penerimanya.",
      "Tunda transfer. Konfirmasi permintaan lewat kontak yang kamu kenal dan periksa tujuan pembayarannya.",
      "Aku belum akan transfer. Aku perlu cek dulu siapa penerimanya.",
    ],
    nl: [
      "Verzoek om geld",
      "Controleer een betaalverzoek via de chat extra goed, vooral als je niet weet wie het geld krijgt.",
      "Wacht met betalen. Controleer het verzoek en de ontvanger via een ander, vertrouwd kanaal.",
      "Ik wacht tot ik weet wie het geld ontvangt.",
    ],
    fr: [
      "Demande d’argent",
      "Vérifiez toute demande de paiement reçue par message, surtout si vous ignorez qui recevra les fonds.",
      "Attendez avant de payer. Vérifiez la demande et l’identité du destinataire par un autre moyen fiable.",
      "Je veux vérifier qui recevra l’argent avant de payer.",
    ],
  },
  wallet: {
    en: [
      "A wallet connection or signature",
      "Wallet approvals can grant access to assets. This message does not establish who is asking.",
      "Dismiss the signature request. Open the service from a known address and review the permissions.",
      "I’ll check in the app. I won’t sign from this link.",
    ],
    id: [
      "Diminta menghubungkan dompet",
      "Persetujuan dari dompet bisa memberi akses ke aset. Pesan ini belum membuktikan siapa yang meminta izin.",
      "Tutup permintaan tanda tangan. Buka layanan dari alamat yang sudah kamu percaya dan cek izinnya.",
      "Aku akan cek langsung lewat aplikasi. Aku tidak akan tanda tangan dari tautan ini.",
    ],
    nl: [
      "Wallet koppelen of ondertekenen",
      "Door toestemming te geven kun je iemand toegang tot je tegoeden geven. Je weet nog niet wie dit vraagt.",
      "Sluit het verzoek. Open de dienst via een vertrouwd adres en controleer de machtigingen.",
      "Ik controleer dit in de app. Via deze link onderteken ik niets.",
    ],
    fr: [
      "Connexion ou signature demandée",
      "Une autorisation peut donner accès à vos actifs. Ce message ne prouve pas l’identité du demandeur.",
      "Fermez la demande de signature. Accédez au service via une adresse connue et vérifiez les autorisations.",
      "Je vais vérifier dans l’application. Je ne signerai rien depuis ce lien.",
    ],
  },
  affection: {
    en: [
      "Affection used as leverage",
      "Making trust or love conditional on compliance can make it hard to say no.",
      "Step away and talk to someone you trust. You can decline without having to prove anything.",
      "I need time. I don’t have to prove how I feel by doing this.",
    ],
    id: [
      "Perasaan dijadikan syarat",
      "Mengaitkan rasa sayang atau kepercayaan dengan kepatuhan bisa membuatmu merasa bersalah saat menolak.",
      "Ambil jeda dan ceritakan ke orang yang kamu percaya. Kamu berhak menolak tanpa membuktikan apa pun.",
      "Aku butuh waktu. Aku tidak perlu membuktikan perasaanku dengan menuruti permintaan ini.",
    ],
    nl: [
      "Emotionele druk",
      "Iemand kan je een schuldgevoel aanpraten door je te vragen je liefde of vertrouwen te bewijzen.",
      "Neem afstand en praat met iemand die je vertrouwt. Je mag nee zeggen zonder iets te bewijzen.",
      "Ik heb even tijd nodig. Ik hoef dit niet te doen om te bewijzen wat ik voel.",
    ],
    fr: [
      "Chantage affectif",
      "Devoir prouver votre amour ou votre confiance peut vous faire culpabiliser si vous refusez.",
      "Prenez du recul et parlez à une personne de confiance. Vous avez le droit de refuser sans vous justifier.",
      "J’ai besoin de temps. Je n’ai pas à faire ça pour prouver mes sentiments.",
    ],
  },
  isolation: {
    en: [
      "Pressure to keep quiet",
      "Secrecy makes it harder to get a second opinion.",
      "Speak to someone you trust outside this conversation before deciding.",
      "I’m getting a second opinion before deciding.",
    ],
    id: [
      "Diminta merahasiakan",
      "Kalau kamu diminta diam, kesempatan untuk mendapat pendapat kedua ikut berkurang.",
      "Hubungi orang yang kamu percaya di luar chat ini sebelum memutuskan.",
      "Aku akan minta pendapat orang lain dulu.",
    ],
    nl: [
      "Verzoek om geheimhouding",
      "Als je dit geheim moet houden, kun je moeilijker een tweede mening krijgen.",
      "Vraag iemand die je vertrouwt buiten deze chat om advies voordat je beslist.",
      "Ik vraag eerst iemand anders om advies.",
    ],
    fr: [
      "Demande de garder le secret",
      "Le secret rend plus difficile la recherche d’un deuxième avis.",
      "Demandez conseil à une personne de confiance en dehors de cette conversation avant de décider.",
      "Je vais demander un autre avis avant de décider.",
    ],
  },
  authority: {
    en: [
      "Claiming authority",
      "Names and titles can be copied. Bisik can’t verify who sent the message.",
      "Contact support from the official app. Avoid numbers and links supplied in the message.",
      "I’ll contact the official team through the app.",
    ],
    id: [
      "Mengaku pihak resmi",
      "Nama dan jabatan di chat mudah ditiru. Bisik tidak bisa memastikan identitas pengirim.",
      "Hubungi dukungan dari aplikasi resmi. Hindari nomor atau tautan yang diberikan pengirim.",
      "Aku akan menghubungi tim resmi lewat aplikasi.",
    ],
    nl: [
      "Beroep op een officiële functie",
      "Namen en functies zijn makkelijk na te bootsen. Bisik kan de afzender niet verifiëren.",
      "Neem via de officiële app contact op met de helpdesk. Gebruik geen nummers of links uit dit bericht.",
      "Ik neem zelf via de app contact op met de helpdesk.",
    ],
    fr: [
      "Identité officielle revendiquée",
      "Un nom ou une fonction peut être usurpé. Bisik ne peut pas vérifier qui vous écrit.",
      "Contactez l’assistance via l’application officielle. Évitez les numéros et les liens reçus dans ce message.",
      "Je contacterai directement l’assistance via l’application.",
    ],
  },
  promise: {
    en: [
      "Promising certain returns",
      "A claim of zero risk can distract you from facts you haven’t verified.",
      "Hold off on payments and verify the claims independently.",
      "I’d like to check those claims before making a decision.",
    ],
    id: [
      "Menjanjikan untung pasti",
      "Klaim tanpa risiko bisa membuatmu mengabaikan hal yang belum bisa diperiksa.",
      "Tahan dulu pembayaran dan periksa sumber klaimnya secara terpisah.",
      "Aku ingin memeriksa klaim itu dulu sebelum memutuskan.",
    ],
    nl: [
      "Gegarandeerde winst beloofd",
      "Een belofte zonder risico kan je afleiden van feiten die je nog niet hebt gecontroleerd.",
      "Wacht met betalen en zoek zelf uit of de beweringen kloppen.",
      "Ik wil dit eerst zelf controleren.",
    ],
    fr: [
      "Promesse de gains garantis",
      "Une promesse de gains sans risque peut détourner votre attention de faits qui restent à vérifier.",
      "Attendez avant de payer et vérifiez vous-même les affirmations.",
      "Je souhaite vérifier ces informations avant de décider.",
    ],
  },
  urgency: {
    en: [
      "Time pressure",
      "A deadline or threat of suspension can push you to act before checking.",
      "Take a break. Open the official app yourself to see if the same notice appears there.",
      "I’ll check this independently before I decide.",
    ],
    id: [
      "Diburu waktu",
      "Batas waktu atau ancaman akun diblokir bisa membuatmu bertindak sebelum sempat mengecek.",
      "Ambil jeda. Buka sendiri aplikasi resmi untuk memeriksa apakah ada pemberitahuan yang sama.",
      "Aku akan cek sendiri dulu sebelum memutuskan.",
    ],
    nl: [
      "Tijdsdruk",
      "Een deadline of dreigende blokkade kan je opjagen zodat je geen tijd neemt om iets te controleren.",
      "Neem even de tijd en kijk zelf in de officiële app of daar dezelfde melding staat.",
      "Ik zoek dit zelf uit voordat ik beslis.",
    ],
    fr: [
      "Pression liée au temps",
      "Un délai court ou une menace de suspension peut vous pousser à agir sans vérifier.",
      "Prenez un moment pour ouvrir l’application officielle et voir si le même avis y figure.",
      "Je vais vérifier de mon côté avant de décider.",
    ],
  },
  link: {
    en: [
      "Directed to a link",
      "Links can lead to lookalike pages. Bisik doesn’t open or scan links.",
      "Use your own bookmark or open the app directly.",
      "I’ll open the app myself.",
    ],
    id: [
      "Diarahkan ke tautan",
      "Alamat yang dikirim lewat chat bisa mengarah ke halaman tiruan. Bisik tidak membuka atau memindai tautan.",
      "Buka aplikasi atau situs lewat penanda yang sudah kamu kenal.",
      "Aku akan buka aplikasinya sendiri.",
    ],
    nl: [
      "Doorverwijzing naar een link",
      "Links kunnen naar nagemaakte pagina’s leiden. Bisik opent en scant geen links.",
      "Open de app rechtstreeks of gebruik je eigen bladwijzer.",
      "Ik open zelf de app.",
    ],
    fr: [
      "Invitation à suivre un lien",
      "Un lien peut mener à une imitation d’un site connu. Bisik n’ouvre ni n’analyse les liens.",
      "Utilisez un favori que vous connaissez ou ouvrez directement l’application.",
      "Je vais ouvrir l’application moi-même.",
    ],
  },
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
// Check the text in all four languages even if it mixes languages or the UI is set to another one.
const additionalRules = {
  secrets:
    /\b(?:herstelzin|herstelwoorden|privésleutel|priv[eé]sleutel|wachtwoord|eenmalige code|verificatiecode|12 woorden|24 woorden|phrase de r[ée]cup[ée]ration|phrase secr[èe]te|cl[ée] priv[ée]e|mot de passe|code (?:de v[ée]rification|[àa] usage unique)|12 mots|24 mots)\b/i,
  money:
    /\b(?:(?:betaal|stuur|maak|boek|stort|geef|envoi[ez]+|envoyer|envoie|payez|paie|payer|versez|verse|transf[èeé]re[rz]?)\b.{0,30}(?:[€$£]?\d+(?:[.,]\d+)?\b|\b(?:geld|aanbetaling|betaling|kosten|borg|frais|argent|acompte|sol|eth|usdt|btc)\b)|activeringskosten|frais d[’']activation|frais de dossier|vooraf betalen)\b/i,
  wallet:
    /\b(?:(?:verbind|koppel|controleer|connecte[rz]?|relie[rz]?|v[ée]rifie[rz]?)\b.{0,26}\b(?:wallet|portefeuille)|(?:onderteken|bevestig|signe[rz]?|approuve[rz]?|valide[rz]?)\b.{0,24}\b(?:transactie|toestemming|bericht|transaction|autorisation|message))\b/i,
  affection:
    /\b(?:als je\b.{0,30}(?:van (?:me|mij) houdt|(?:me|mij) vertrouwt|om (?:me|mij) geeft)|bewijs\b.{0,20}(?:liefde|vertrouwen)|si (?:tu|vous)\b.{0,26}(?:m[’']aimes?|m[’']aimez|me fais confiance|me faites confiance|tiens [àa] moi)|prouve[rz]?\b.{0,20}(?:amour|confiance))\b/i,
  isolation:
    /\b(?:vertel\b.{0,25}\bniemand|zeg (?:het |dit )?(?:tegen niemand|niet door)|hou[d]? (?:dit|het) (?:geheim|voor je)|dit blijft tussen ons|(?:n[’']en|ne)\b.{0,24}(?:personne|pas un mot)|garde[rz]? (?:ça|ceci|cela) (?:secret|pour toi|entre nous)|entre nous uniquement)\b/i,
  authority:
    /(?:\b(?:offici[eë]le (?:helpdesk|klantenservice|ondersteuning|beheerder)|(?:ik ben|wij zijn)\b.{0,20}\b(?:beheerder|helpdesk|klantenservice)|support officiel|assistance officielle|service client officiel|(?:je suis|nous sommes)\b.{0,18}\b(?:administrateur|mod[ée]rateur|support|service client))\b)/i,
  promise:
    /\b(?:gegarandeerd[e]? (?:winst|rendement)|zonder risico|verdubbel je geld|sans risque|(?:gain|profit|rendement)s? garantis?|double[rz]? (?:ton|votre) argent)\b/i,
  urgency:
    /(?:\b(?:over|binnen|nog|dans|sous|reste)\s+\d+\s+(?:minuten|seconden|minuut|minutes?|secondes?)\b|\b(?:laatste kans|onmiddellijk|meteen|geblokkeerd|bevroren|geschort|nu (?:nog|meteen)|derni[èe]re chance|imm[ée]diatement|tout de suite|maintenant|suspendu|bloqu[ée])\b|\b(?:stuur|betaal|klik|maak)\b.{0,22}\bnu\b)/i,
  link: /\b(?:clique[rz]?|ouvre[rz]?|visite[rz]?|suive[rz]?|klik|open|bezoek)\b.{0,20}\b(?:lien|ici|site|link|hier|website)\b/i,
};
const caution =
  /\b(?:jangan(?: pernah)?|jgn|never|do not|don.t|tidak (?:pernah|akan)|won.t|no one should|beware|hindari|waspada|please avoid|nooit|niet|geen|pas op|jamais|ne (?:donne|partage|communique|divulgue|clique|transmets|paie|fais)\w* pas|ne pas|attention)\b/i;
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
      const match = re.exec(s) ?? additionalRules[id].exec(s);
      if (!match) return false;
      const prefix = s
        .slice(0, match.index)
        .split(/[,;]|\b(?:but|tapi|namun|mais|maar)\b/i)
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
  return /(?:\b(?:0x)?[0-9a-f]{64}\b|\b[1-9A-HJ-NP-Za-km-z]{80,90}\b|\[(?:\s*\d{1,3}\s*,){30,}|\b(?:seed phrase|private key|recovery phrase|secret key|password|kata sandi|frasa pemulihan|herstelzin|wachtwoord|priv[eé]sleutel|mot de passe|phrase de r[ée]cup[ée]ration|cl[ée] priv[ée]e)\s*(?:is |aku |saya |gue )?[:=]\s*\S+|\b(?:otp|pin|kode verifikasi|password|passcode|verificatiecode|eenmalige code|code de v[ée]rification|code [àa] usage unique)\D{0,16}\d{4,8}\b)/im.test(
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
