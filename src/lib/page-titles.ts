import type { SiteLanguage } from "./site-language";

const titles = [
  {
    "en": "SolShield: know before you sign",
    "id": "SolShield: tahu dulu sebelum tanda tangan",
    "nl": "SolShield: weet het voor je tekent",
    "fr": "SolShield : savoir avant de signer"
  },
  {
    "en": "SolShield BuildCheck: does the tech really work?",
    "id": "SolShield BuildCheck: teknologinya beneran jalan?",
    "nl": "SolShield BuildCheck: werkt de techniek echt?",
    "fr": "SolShield BuildCheck : la technologie marche-t-elle vraiment ?"
  },
  {
    "en": "SolShield MCP | Pre-Sign Security for AI Trading Agents",
    "id": "SolShield MCP · Pemeriksaan sebelum tanda tangan untuk agen perdagangan AI",
    "nl": "SolShield MCP · Controle vóór ondertekening voor AI-handelsagents",
    "fr": "SolShield MCP · Contrôle avant signature pour les agents de trading IA"
  },
  {
    "en": "Security Agents | SolShield",
    "id": "Asisten keamanan · SolShield",
    "nl": "Beveiligingsassistenten · SolShield",
    "fr": "Assistants de sécurité · SolShield"
  },
  {
    "en": "Airdrop Check | SolShield",
    "id": "Periksa airdrop · SolShield",
    "nl": "Airdrop controleren · SolShield",
    "fr": "Vérifier un airdrop · SolShield"
  },
  {
    "en": "Rug Autopsy Generator | SolShield Forensic Attack Timeline",
    "id": "Linimasa insiden rug pull · SolShield",
    "nl": "Tijdlijn van een rug pull · SolShield",
    "fr": "Chronologie d’un rug pull · SolShield"
  },
  {
    "en": "Compare holder snapshots · SolShield BuildCheck",
    "id": "Bandingkan data pemegang token · SolShield BuildCheck",
    "nl": "Momentopnamen van tokenhouders vergelijken · SolShield BuildCheck",
    "fr": "Comparer les relevés des détenteurs · SolShield BuildCheck"
  },
  {
    "en": "Deployer Leaderboard · SolShield® BuildCheck",
    "id": "Peringkat pembuat kontrak · SolShield® BuildCheck",
    "nl": "Ranglijst van contractmakers · SolShield® BuildCheck",
    "fr": "Classement des créateurs de contrats · SolShield® BuildCheck"
  },
  {
    "en": "Public Audit Feed · SolShield® BuildCheck",
    "id": "Daftar audit publik · SolShield® BuildCheck",
    "nl": "Openbaar auditoverzicht · SolShield® BuildCheck",
    "fr": "Fil des audits publics · SolShield® BuildCheck"
  },
  {
    "en": "Token scan history · SolShield BuildCheck",
    "id": "Riwayat pemeriksaan token · SolShield BuildCheck",
    "nl": "Geschiedenis van tokenscans · SolShield BuildCheck",
    "fr": "Historique des analyses de jetons · SolShield BuildCheck"
  },
  {
    "en": "Pulse Launch Radar · SolShield® BuildCheck",
    "id": "Pulse · Radar peluncuran token · SolShield® BuildCheck",
    "nl": "Pulse · Radar voor tokenlanceringen · SolShield® BuildCheck",
    "fr": "Pulse · Radar des lancements de jetons · SolShield® BuildCheck"
  },
  {
    "en": "SolShield® Dev Lineage & Cabal Tree — Rugpuller Wallet Forensics",
    "id": "Riwayat pengembang dan jaringan dompet · SolShield®",
    "nl": "Herkomst van ontwikkelaars en walletverbanden · SolShield®",
    "fr": "Historique des développeurs et liens entre portefeuilles · SolShield®"
  },
  {
    "en": "SolShield Docs | A guide to the research tools",
    "id": "Dokumentasi SolShield · Panduan alat riset",
    "nl": "SolShield-documentatie · Gids voor onderzoekstools",
    "fr": "Documentation SolShield · Guide des outils de recherche"
  },
  {
    "en": "SolShield Methodology | Reading the evidence",
    "id": "Metodologi SolShield · Memahami bukti",
    "nl": "SolShield-methodologie · Bewijs interpreteren",
    "fr": "Méthodologie SolShield · Comprendre les preuves"
  },
  {
    "en": "Privacy Policy — SolShield Browser Guard & Protocol",
    "id": "Kebijakan privasi · SolShield dan Browser Guard",
    "nl": "Privacybeleid · SolShield en Browser Guard",
    "fr": "Politique de confidentialité · SolShield et Browser Guard"
  },
  {
    "en": "Privacy Check · SolShield",
    "id": "Pemeriksaan privasi · SolShield",
    "nl": "Privacycontrole · SolShield",
    "fr": "Vérification de la confidentialité · SolShield"
  },
  {
    "en": "Privacy Watch · SolShield",
    "id": "Privacy Watch · Pemantauan privasi SolShield",
    "nl": "Privacy Watch · Privacybewaking van SolShield",
    "fr": "Privacy Watch · Suivi de confidentialité SolShield"
  },
  {
    "en": "SolShield Lean 4 Formal Proofs, sBPF Binary & Repo Verifier",
    "id": "Bukti formal Lean 4, biner sBPF, dan verifikasi repositori · SolShield",
    "nl": "Formele Lean 4-bewijzen, sBPF-binary en repositoryverificatie · SolShield",
    "fr": "Preuves formelles Lean 4, binaire sBPF et vérification de dépôt · SolShield"
  },
  {
    "en": "Recipient Check | SolShield",
    "id": "Periksa penerima · SolShield",
    "nl": "Ontvanger controleren · SolShield",
    "fr": "Vérifier le destinataire · SolShield"
  },
  {
    "en": "$SHIELD Holder Utility & Tier Verifier | SolShield®",
    "id": "Manfaat dan tingkat pemegang $SHIELD · SolShield®",
    "nl": "Voordelen en niveaus voor $SHIELD-houders · SolShield®",
    "fr": "Avantages et niveaux des détenteurs de $SHIELD · SolShield®"
  },
  {
    "en": "SolShield® Wallet Detox — Zero-Retention SPL & Token-2022 Approval Auditor",
    "id": "Wallet Detox · Pemeriksaan izin SPL dan Token-2022 tanpa retensi",
    "nl": "Wallet Detox · SPL- en Token-2022-machtigingen controleren zonder gegevensopslag",
    "fr": "Wallet Detox · Audit des autorisations SPL et Token-2022 sans conservation des données"
  },
  {
    "en": "Wallet Incident Check | SolShield",
    "id": "Pemeriksaan insiden dompet · SolShield",
    "nl": "Walletincident onderzoeken · SolShield",
    "fr": "Examiner un incident de portefeuille · SolShield"
  },
  {
    "en": "Wallets to Watch | SolShield Multi-Chain Wallet Tracker",
    "id": "Pantau dompet di berbagai jaringan · SolShield",
    "nl": "Wallets volgen op meerdere netwerken · SolShield",
    "fr": "Suivi de portefeuilles sur plusieurs réseaux · SolShield"
  },
  {
    "en": "Proof-of-Ship Watchdog | SolShield Post-Launch Rug Monitor",
    "id": "Pantau proyek setelah peluncuran · SolShield",
    "nl": "Projectbewaking na lancering · SolShield",
    "fr": "Surveillance des projets après lancement · SolShield"
  },
  {
    "en": "SolShield® BuildCheck — Check Project Claims Against Code & Onchain Activity",
    "id": "SolShield® BuildCheck · Cek klaim proyek dengan kode dan data onchain",
    "nl": "SolShield® BuildCheck · Toets projectclaims aan code en onchain-activiteit",
    "fr": "SolShield® BuildCheck · Comparez les promesses d’un projet au code et à l’activité onchain"
  },
  {
    "en": "SolShield® BuildCheck — Forensic Proof & Browser Audit Report",
    "id": "SolShield® BuildCheck · Laporan bukti dan audit browser",
    "nl": "SolShield® BuildCheck · Onderzoeksbewijs en browseraudit",
    "fr": "SolShield® BuildCheck · Rapport de preuves et d’audit du navigateur"
  },
  {
    "en": "Venice Vision Phishing Scanner | SolShield®",
    "id": "Pemindai Phishing Venice Vision · SolShield®",
    "nl": "Venice Vision Phishingscanner · SolShield®",
    "fr": "Scanner Anti-Phishing Venice Vision · SolShield®"
  }
];

export function localizePageTitle(current: string, lang: SiteLanguage) {
  return titles.find(title => Object.values(title).includes(current))?.[lang] ?? current;
}

