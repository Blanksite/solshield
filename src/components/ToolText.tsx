"use client";

import { toolMessage } from "@/lib/tool-messages";
import type { ReactNode } from "react";
import { useSiteLanguage } from "./SiteLanguage";
import type { SiteLanguage } from "@/lib/site-language";

const copy = {
  "Home": {
    id: "Beranda",
    nl: "Start",
    fr: "Accueil",
  },
  "Security agents": {
    id: "Asisten keamanan",
    nl: "Beveiligingsassistenten",
    fr: "Assistants de sécurité",
  },
  "Airdrop Check": {
    id: "Pemeriksaan airdrop",
    nl: "Airdropcontrole",
    fr: "Vérification d’airdrop",
  },
  "Give Airdrop Review a claim link or unsigned transaction. See what assets could move and which permissions the claim requests.": {
    id: "Masukkan tautan klaim atau transaksi yang belum ditandatangani. Lihat aset yang mungkin berpindah dan izin yang diminta saat klaim.",
    nl: "Voer een claimlink of een niet-ondertekende transactie in. Bekijk welke bezittingen kunnen worden verplaatst en welke machtigingen de claim vraagt.",
    fr: "Saisissez un lien de réclamation ou une transaction non signée. Voyez quels actifs pourraient être transférés et quelles autorisations sont demandées.",
  },
  "Recipient Check": {
    id: "Pemeriksaan penerima",
    nl: "Ontvanger controleren",
    fr: "Vérification du destinataire",
  },
  "Before you send, compare the destination in your wallet with an address you confirmed with the recipient.": {
    id: "Sebelum mengirim, bandingkan alamat tujuan di wallet dengan alamat yang sudah dikonfirmasi oleh penerima.",
    nl: "Vergelijk vóór het versturen het bestemmingsadres in je wallet met een adres dat je bij de ontvanger hebt bevestigd.",
    fr: "Avant d’envoyer, comparez l’adresse de destination dans votre portefeuille avec celle que vous avez confirmée auprès du destinataire.",
  },
  "Privacy Check": {
    id: "Pemeriksaan privasi",
    nl: "Privacycontrole",
    fr: "Vérification de confidentialité",
  },
  "Preview what a payment reveals before you sign, or look up a finalized Solana transaction to see its public receipt.": {
    id: "Lihat data pembayaran yang akan terlihat sebelum menandatangani, atau cari transaksi Solana yang sudah final untuk melihat bukti publiknya.",
    nl: "Bekijk vóór ondertekening wat een betaling zichtbaar maakt, of zoek het openbare bewijs van een definitief bevestigde Solana-transactie op.",
    fr: "Avant de signer, voyez quelles données du paiement seront visibles, ou consultez le reçu public d’une transaction Solana finalisée.",
  },
  "Monitor a wallet with Privacy Watch →": {
    id: "Pantau wallet dengan Privacy Watch →",
    nl: "Volg een wallet met Privacy Watch →",
    fr: "Suivre un portefeuille avec Privacy Watch →",
  },
  "Default Ring specification ↗": {
    id: "Spesifikasi Default Ring ↗",
    nl: "Specificatie van Default Ring ↗",
    fr: "Spécification de Default Ring ↗",
  },
  "Tx Firewall": {
    id: "Firewall transaksi",
    nl: "Transactiefirewall",
    fr: "Pare-feu de transactions",
  },
  "Watch one public Solana address and see which finalized Rings payments reveal their amount.": {
    id: "Pantau satu alamat publik Solana dan lihat pembayaran Rings final mana yang menampilkan jumlahnya.",
    nl: "Volg één openbaar Solana-adres en zie bij welke definitief bevestigde Rings-betalingen het bedrag zichtbaar is.",
    fr: "Suivez une adresse publique Solana et voyez quels paiements Rings finalisés révèlent leur montant.",
  },
  "Inspect a single transaction": {
    id: "Periksa satu transaksi",
    nl: "Een transactie controleren",
    fr: "Examiner une transaction",
  },
  "Explore security agents": {
    id: "Lihat asisten keamanan",
    nl: "Beveiligingsassistenten bekijken",
    fr: "Explorer les assistants de sécurité",
  },
  "Back to sol-shield.xyz": {
    id: "Kembali ke sol-shield.xyz",
    nl: "Terug naar sol-shield.xyz",
    fr: "Retour à sol-shield.xyz",
  },
  "Updated December 2, 2026": {
    id: "Diperbarui 2 Desember 2026",
    nl: "Bijgewerkt op 2 december 2026",
    fr: "Mise à jour le 2 décembre 2026",
  },
  "Dual-Lane Privacy Architecture": {
    id: "Dua jalur perlindungan privasi",
    nl: "Privacy in twee onderdelen",
    fr: "Deux volets de confidentialité",
  },
  "SolShield® & Browser Guard Privacy Policy": {
    id: "Kebijakan privasi SolShield® dan Browser Guard",
    nl: "Privacybeleid van SolShield® en Browser Guard",
    fr: "Politique de confidentialité de SolShield® et de Browser Guard",
  },
  "SolShield inspects supported wallet requests before signing. Remote checks can process a hostname, public wallet address, transaction, or audit target. Private keys and seed phrases stay in your wallet.": {
    id: "SolShield memeriksa permintaan wallet yang didukung sebelum ditandatangani. Pemeriksaan jarak jauh dapat memproses nama host, alamat publik wallet, transaksi, atau target audit. Kunci pribadi dan frasa pemulihan tetap berada di wallet Anda.",
    nl: "SolShield controleert ondersteunde walletverzoeken vóór ondertekening. Controles op afstand kunnen een hostnaam, openbaar walletadres, transactie of controledoel verwerken. Privésleutels en herstelzinnen blijven in je wallet.",
    fr: "SolShield examine les requêtes de portefeuille prises en charge avant signature. Une vérification à distance peut traiter un nom d’hôte, une adresse publique, une transaction ou une cible d’audit. Vos clés privées et phrases de récupération restent dans votre portefeuille.",
  },
  "Docs": {
    id: "Dokumentasi",
    nl: "Documentatie",
    fr: "Documentation",
  },
  "Methodology": {
    id: "Metodologi",
    nl: "Werkwijze",
    fr: "Méthodologie",
  },
  "On this page": {
    id: "Di halaman ini",
    nl: "Op deze pagina",
    fr: "Sur cette page",
  },
  "Privacy Policy": {
    id: "Kebijakan privasi",
    nl: "Privacybeleid",
    fr: "Politique de confidentialité",
  },
  "Read the methodology": {
    id: "Baca metodologi",
    nl: "Lees de werkwijze",
    fr: "Lire la méthodologie",
  },
  "Open the user guide": {
    id: "Buka panduan pengguna",
    nl: "Open de handleiding",
    fr: "Ouvrir le guide",
  },
  "Using SolShield": {
    id: "Menggunakan SolShield",
    nl: "SolShield gebruiken",
    fr: "Utiliser SolShield",
  },
  "Reading the evidence": {
    id: "Membaca bukti",
    nl: "Bewijs beoordelen",
    fr: "Lire les éléments de preuve",
  },
  "Choose a tool for the project claim, unsigned transaction, or settled transfer you want to investigate.": {
    id: "Pilih alat yang sesuai untuk memeriksa klaim proyek, transaksi yang belum ditandatangani, atau transfer yang telah selesai.",
    nl: "Kies het hulpmiddel voor de projectclaim, niet-ondertekende transactie of afgeronde transfer die je wilt onderzoeken.",
    fr: "Choisissez l’outil adapté à l’affirmation d’un projet, à la transaction non signée ou au transfert déjà effectué que vous souhaitez examiner.",
  },
  "Follow a finding from its score to the source, and see which questions the available data can answer.": {
    id: "Telusuri temuan dari skor hingga sumbernya dan lihat pertanyaan yang bisa dijawab data yang tersedia.",
    nl: "Volg een bevinding van de score tot de bron en bekijk welke vragen je met de beschikbare gegevens kunt beantwoorden.",
    fr: "Remontez d’un score à sa source et voyez à quelles questions les données disponibles permettent de répondre.",
  },
  "Check a project": {
    id: "Periksa proyek",
    nl: "Een project controleren",
    fr: "Vérifier un projet",
  },
  "Review an airdrop before signing": {
    id: "Periksa airdrop sebelum tanda tangan",
    nl: "Een airdrop controleren vóór ondertekening",
    fr: "Vérifier un airdrop avant de signer",
  },
  "Trace a wallet transfer": {
    id: "Lacak transfer wallet",
    nl: "Een wallettransfer volgen",
    fr: "Suivre un transfert de portefeuille",
  },
  "Inspect a Rings payment": {
    id: "Periksa pembayaran Rings",
    nl: "Een Rings-betaling controleren",
    fr: "Examiner un paiement Rings",
  },
  "Connect an AI agent": {
    id: "Hubungkan agen AI",
    nl: "Een AI-agent verbinden",
    fr: "Connecter un agent IA",
  },
  "Build integrity and token risk": {
    id: "Integritas produk dan risiko token",
    nl: "Productintegriteit en tokenrisico",
    fr: "Intégrité du projet et risque du jeton",
  },
  "Evidence coverage": {
    id: "Cakupan bukti",
    nl: "Beschikbare bewijsbronnen",
    fr: "Couverture des preuves",
  },
  "Previews and settled transfers": {
    id: "Pratinjau dan transfer yang telah selesai",
    nl: "Vooraf bekijken en afgeronde transfers",
    fr: "Prévisualisations et transferts effectués",
  },
  "Open BuildCheck →": {
    id: "Buka BuildCheck →",
    nl: "Open BuildCheck →",
    fr: "Ouvrir BuildCheck →",
  },
  "Open Airdrop Check →": {
    id: "Buka pemeriksaan airdrop →",
    nl: "Open de airdropcontrole →",
    fr: "Ouvrir la vérification d’airdrop →",
  },
  "Open Wallet Incident Check →": {
    id: "Buka pemeriksaan insiden wallet →",
    nl: "Open het walletonderzoek →",
    fr: "Ouvrir l’analyse d’incident →",
  },
  "Open Privacy Check →": {
    id: "Buka pemeriksaan privasi →",
    nl: "Open de privacycontrole →",
    fr: "Ouvrir la vérification de confidentialité →",
  },
  "Watch a public wallet →": {
    id: "Pantau wallet publik →",
    nl: "Volg een openbare wallet →",
    fr: "Suivre un portefeuille public →",
  },
  "Open MCP setup →": {
    id: "Buka pengaturan MCP →",
    nl: "Open de MCP-instellingen →",
    fr: "Ouvrir la configuration MCP →",
  },
  "Follow a transfer in Wallet Incident Check →": {
    id: "Ikuti alur transfer di pemeriksaan insiden wallet →",
    nl: "Volg een transfer in het walletonderzoek →",
    fr: "Suivre un transfert dans l’analyse d’incident →",
  },
  "Top wallets and excluded vaults": {
    id: "Wallet terbesar dan vault yang dikecualikan",
    nl: "Grootste wallets en uitgesloten kluizen",
    fr: "Principaux portefeuilles et coffres exclus",
  },
  "Matching a claim to a receipt": {
    id: "Mencocokkan klaim dengan bukti transaksi",
    nl: "Een claim aan een transactiebewijs koppelen",
    fr: "Rapprocher une affirmation d’un reçu",
  },
  "Compare addresses": {
    id: "Bandingkan alamat",
    nl: "Adressen vergelijken",
    fr: "Comparer les adresses",
  },
  "Address format": {
    id: "Format alamat",
    nl: "Adresformaat",
    fr: "Format d’adresse",
  },
  "Destination address": {
    id: "Alamat tujuan",
    nl: "Bestemmingsadres",
    fr: "Adresse de destination",
  },
  "Trusted reference": {
    id: "Alamat pembanding tepercaya",
    nl: "Vertrouwd referentieadres",
    fr: "Adresse de référence fiable",
  },
  "Destination": {
    id: "Tujuan",
    nl: "Bestemming",
    fr: "Destination",
  },
  "Addresses match": {
    id: "Kedua alamat cocok",
    nl: "De adressen komen overeen",
    fr: "Les adresses correspondent",
  },
  "Addresses differ": {
    id: "Kedua alamat berbeda",
    nl: "De adressen verschillen",
    fr: "Les adresses diffèrent",
  },
  "Character differences": {
    id: "Karakter yang berbeda",
    nl: "Verschillende tekens",
    fr: "Différences de caractères",
  },
  "Both addresses stay in this browser.": {
    id: "Kedua alamat tetap di browser ini.",
    nl: "Beide adressen blijven in deze browser.",
    fr: "Les deux adresses restent dans ce navigateur.",
  },
  "Paste the address you are about to send funds to.": {
    id: "Tempel alamat tujuan pengiriman dana.",
    nl: "Plak het adres waar je geld naartoe wilt sturen.",
    fr: "Collez l’adresse à laquelle vous allez envoyer les fonds.",
  },
  "Paste a Solana address": {
    id: "Tempel alamat Solana",
    nl: "Plak een Solana-adres",
    fr: "Collez une adresse Solana",
  },
  "Paste the independently confirmed address": {
    id: "Tempel alamat yang sudah Anda konfirmasi secara terpisah",
    nl: "Plak het onafhankelijk bevestigde adres",
    fr: "Collez l’adresse que vous avez vérifiée séparément",
  },
  "Get this from the recipient through a separate channel, or use a saved contact.": {
    id: "Minta alamat lewat jalur komunikasi lain atau gunakan kontak tersimpan.",
    nl: "Vraag de ontvanger via een ander kanaal om dit adres of gebruik een opgeslagen contact.",
    fr: "Demandez l’adresse au destinataire par un autre canal ou utilisez un contact enregistré.",
  },
  "Ethereum, Base and other EVM networks use the same address format. Confirm the intended chain in your wallet.": {
    id: "Ethereum, Base, dan jaringan EVM lain memakai format alamat yang sama. Periksa jaringan tujuan di wallet Anda.",
    nl: "Ethereum, Base en andere EVM-netwerken gebruiken hetzelfde adresformaat. Controleer het bedoelde netwerk in je wallet.",
    fr: "Ethereum, Base et les autres réseaux EVM utilisent le même format d’adresse. Vérifiez le réseau dans votre portefeuille.",
  },
  "Clear": {
    id: "Kosongkan",
    nl: "Wissen",
    fr: "Effacer",
  },
  "Saved contacts": {
    id: "Kontak tersimpan",
    nl: "Opgeslagen contacten",
    fr: "Contacts enregistrés",
  },
  "Contact name": {
    id: "Nama kontak",
    nl: "Contactnaam",
    fr: "Nom du contact",
  },
  "Save trusted reference": {
    id: "Simpan alamat tepercaya",
    nl: "Vertrouwd adres opslaan",
    fr: "Enregistrer l’adresse de confiance",
  },
  "Enter a valid trusted reference to save it.": {
    id: "Masukkan alamat tepercaya yang valid untuk menyimpannya.",
    nl: "Voer een geldig referentieadres in om het op te slaan.",
    fr: "Saisissez une adresse de référence valide pour l’enregistrer.",
  },
  "Remove": {
    id: "Hapus",
    nl: "Verwijderen",
    fr: "Supprimer",
  },
  "Keep": {
    id: "Simpan",
    nl: "Behouden",
    fr: "Conserver",
  },
  "Use": {
    id: "Gunakan",
    nl: "Gebruiken",
    fr: "Utiliser",
  },
  "Remove this contact?": {
    id: "Hapus kontak ini?",
    nl: "Dit contact verwijderen?",
    fr: "Supprimer ce contact ?",
  },
  "e.g. Treasury": {
    id: "Contoh: Kas tim",
    nl: "Bijv. Schatkist",
    fr: "Par ex. Trésorerie",
  },
  "Input type": {
    id: "Jenis masukan",
    nl: "Soort invoer",
    fr: "Type de saisie",
  },
  "Claim link": {
    id: "Tautan klaim",
    nl: "Claimlink",
    fr: "Lien de réclamation",
  },
  "Transaction data": {
    id: "Data transaksi",
    nl: "Transactiegegevens",
    fr: "Données de transaction",
  },
  "Paste your claim link": {
    id: "Tempel tautan klaim",
    nl: "Plak je claimlink",
    fr: "Collez le lien de réclamation",
  },
  "Paste the unsigned transaction": {
    id: "Tempel transaksi yang belum ditandatangani",
    nl: "Plak de niet-ondertekende transactie",
    fr: "Collez la transaction non signée",
  },
  "Solana Base64 or EVM transaction JSON": {
    id: "Base64 Solana atau JSON transaksi EVM",
    nl: "Solana-transactie in Base64 of EVM-transactie in JSON",
    fr: "Transaction Solana en Base64 ou EVM en JSON",
  },
  "Network": {
    id: "Jaringan",
    nl: "Netwerk",
    fr: "Réseau",
  },
  "Auto-detect": {
    id: "Deteksi otomatis",
    nl: "Automatisch detecteren",
    fr: "Détection automatique",
  },
  "Add a wallet address (optional)": {
    id: "Tambahkan alamat wallet (opsional)",
    nl: "Walletadres toevoegen (optioneel)",
    fr: "Ajouter une adresse de portefeuille (facultatif)",
  },
  "Public wallet address": {
    id: "Alamat wallet publik",
    nl: "Openbaar walletadres",
    fr: "Adresse publique du portefeuille",
  },
  "For a Solana Action, we share this public address with the action provider. Leave it blank to use an example address.": {
    id: "Untuk Solana Action, alamat publik ini dikirim ke penyedia aksi. Kosongkan untuk memakai alamat contoh.",
    nl: "Voor een Solana Action delen we dit openbare adres met de aanbieder. Laat het leeg om een voorbeeldadres te gebruiken.",
    fr: "Pour une Solana Action, cette adresse publique est transmise au fournisseur. Laissez le champ vide pour utiliser une adresse d’exemple.",
  },
  "Leave blank to use the transaction sender or Solana fee payer.": {
    id: "Kosongkan untuk memakai alamat pengirim atau pembayar biaya Solana.",
    nl: "Laat leeg voor de afzender of de betaler van de Solana-kosten.",
    fr: "Laissez le champ vide pour utiliser l’expéditeur ou le payeur des frais Solana.",
  },
  "Checking…": {
    id: "Memeriksa…",
    nl: "Controleren…",
    fr: "Vérification…",
  },
  "Check link": {
    id: "Periksa tautan",
    nl: "Link controleren",
    fr: "Vérifier le lien",
  },
  "Preview transaction": {
    id: "Pratinjau transaksi",
    nl: "Transactie vooraf bekijken",
    fr: "Prévisualiser la transaction",
  },
  "Check results": {
    id: "Hasil pemeriksaan",
    nl: "Resultaten",
    fr: "Résultats",
  },
  "Review before claiming": {
    id: "Tinjau sebelum mengeklaim",
    nl: "Controleer voordat je claimt",
    fr: "À examiner avant de réclamer",
  },
  "Inspection mode": {
    id: "Mode pemeriksaan",
    nl: "Onderzoeksmodus",
    fr: "Mode de vérification",
  },
  "Before signing": {
    id: "Sebelum tanda tangan",
    nl: "Vóór ondertekening",
    fr: "Avant la signature",
  },
  "Mainnet receipt": {
    id: "Bukti transaksi mainnet",
    nl: "Transactiebewijs op mainnet",
    fr: "Reçu du réseau principal",
  },
  "Inspect a transaction": {
    id: "Periksa transaksi",
    nl: "Een transactie controleren",
    fr: "Inspecter une transaction",
  },
  "The decoder runs on your device. You can preview an unsigned transaction without connecting a wallet.": {
    id: "Transaksi dibaca di perangkat Anda. Pratinjau transaksi yang belum ditandatangani tanpa menghubungkan wallet.",
    nl: "De decoder werkt op je apparaat. Bekijk een niet-ondertekende transactie zonder een wallet te verbinden.",
    fr: "Le décodeur s’exécute sur votre appareil. Prévisualisez une transaction non signée sans connecter de portefeuille.",
  },
  "Try a devnet example": {
    id: "Coba contoh devnet",
    nl: "Probeer een devnet-voorbeeld",
    fr: "Essayer un exemple sur devnet",
  },
  "Confidential transfer": {
    id: "Transfer rahasia",
    nl: "Vertrouwelijke transfer",
    fr: "Transfert confidentiel",
  },
  "Public withdrawal": {
    id: "Penarikan publik",
    nl: "Openbare opname",
    fr: "Retrait public",
  },
  "Serialized transaction (Base64)": {
    id: "Data transaksi (Base64)",
    nl: "Geserialiseerde transactie (Base64)",
    fr: "Transaction sérialisée (Base64)",
  },
  "Paste a serialized Solana transaction…": {
    id: "Tempel data transaksi Solana…",
    nl: "Plak een geserialiseerde Solana-transactie…",
    fr: "Collez une transaction Solana sérialisée…",
  },
  "Check visibility": {
    id: "Periksa data yang terlihat",
    nl: "Zichtbaarheid controleren",
    fr: "Vérifier la visibilité",
  },
  "What is visible on-chain?": {
    id: "Apa yang terlihat di blockchain?",
    nl: "Wat is zichtbaar op de blockchain?",
    fr: "Qu’est-ce qui est visible sur la blockchain ?",
  },
  "Finalized on Solana mainnet": {
    id: "Difinalisasi di mainnet Solana",
    nl: "Definitief bevestigd op Solana-mainnet",
    fr: "Finalisée sur le réseau principal Solana",
  },
  "View mainnet transaction ↗": {
    id: "Lihat transaksi mainnet ↗",
    nl: "Mainnet-transactie bekijken ↗",
    fr: "Voir la transaction sur le réseau principal ↗",
  },
  "View devnet transaction ↗": {
    id: "Lihat transaksi devnet ↗",
    nl: "Devnet-transactie bekijken ↗",
    fr: "Voir la transaction sur devnet ↗",
  },
  "Ask Venice AI": {
    id: "Tanya Venice AI",
    nl: "Vraag het Venice AI",
    fr: "Demander à Venice AI",
  },
  "Choose an example or inspect your transaction to see who and what is visible.": {
    id: "Pilih contoh atau periksa transaksi Anda untuk melihat siapa dan apa yang terlihat.",
    nl: "Kies een voorbeeld of controleer je transactie om te zien wie en wat zichtbaar is.",
    fr: "Choisissez un exemple ou examinez votre transaction pour voir quelles personnes et données sont visibles.",
  },
  "Look up a signature to see its finalized receipt and payment visibility.": {
    id: "Cari tanda tangan transaksi untuk melihat bukti final dan data pembayaran yang terlihat.",
    nl: "Zoek een transactiehandtekening op om het definitieve bewijs en de zichtbare betaalgegevens te bekijken.",
    fr: "Recherchez une signature pour voir le reçu final et les données de paiement visibles.",
  },
  "The explanation request contains only the operation type and your selected question.": {
    id: "Permintaan penjelasan hanya memuat jenis operasi dan pertanyaan yang dipilih.",
    nl: "Het verzoek bevat alleen het soort handeling en de gekozen vraag.",
    fr: "La demande d’explication contient uniquement le type d’opération et la question choisie.",
  },
  "Getting explanation…": {
    id: "Mengambil penjelasan…",
    nl: "Uitleg ophalen…",
    fr: "Recherche de l’explication…",
  },
  "Explain visibility": {
    id: "Jelaskan data yang terlihat",
    nl: "Zichtbaarheid toelichten",
    fr: "Expliquer la visibilité",
  },
  "Local explanation": {
    id: "Penjelasan lokal",
    nl: "Lokale uitleg",
    fr: "Explication locale",
  },
  "Look up a finalized transaction": {
    id: "Cari transaksi yang sudah final",
    nl: "Een definitief bevestigde transactie opzoeken",
    fr: "Rechercher une transaction finalisée",
  },
  "SolShield sends the public signature to its Solana mainnet RPC to retrieve the receipt.": {
    id: "SolShield mengirim tanda tangan publik ke RPC mainnet Solana untuk mengambil bukti transaksi.",
    nl: "SolShield stuurt de openbare transactiehandtekening naar zijn Solana-mainnet-RPC om het bewijs op te halen.",
    fr: "SolShield transmet la signature publique à son RPC du réseau principal Solana pour obtenir le reçu.",
  },
  "Try a mainnet receipt": {
    id: "Coba bukti transaksi mainnet",
    nl: "Probeer een mainnet-transactiebewijs",
    fr: "Essayer un reçu du réseau principal",
  },
  "Transaction signature or explorer link": {
    id: "Tanda tangan transaksi atau tautan penjelajah",
    nl: "Transactiehandtekening of explorerlink",
    fr: "Signature de transaction ou lien d’explorateur",
  },
  "Paste a signature or transaction link": {
    id: "Tempel tanda tangan atau tautan transaksi",
    nl: "Plak een handtekening of transactielink",
    fr: "Collez une signature ou un lien de transaction",
  },
  "Reading mainnet…": {
    id: "Membaca mainnet…",
    nl: "Mainnet uitlezen…",
    fr: "Lecture du réseau principal…",
  },
  "Look up receipt": {
    id: "Cari bukti transaksi",
    nl: "Transactiebewijs opzoeken",
    fr: "Rechercher le reçu",
  },
  "Watched wallet": {
    id: "Wallet yang dipantau",
    nl: "Gevolgde wallet",
    fr: "Portefeuille suivi",
  },
  "Loading Privacy Watch…": {
    id: "Memuat Privacy Watch…",
    nl: "Privacy Watch laden…",
    fr: "Chargement de Privacy Watch…",
  },
  "Notify me when a payment amount is public": {
    id: "Beri tahu saya jika jumlah pembayaran terlihat publik",
    nl: "Meld het als het bedrag van een betaling openbaar is",
    fr: "Me prévenir quand le montant d’un paiement est public",
  },
  "Stop watching": {
    id: "Hentikan pemantauan",
    nl: "Volgen stoppen",
    fr: "Arrêter le suivi",
  },
  "Enter a public address. No wallet connection or signature required.": {
    id: "Masukkan alamat publik. Anda tidak perlu menghubungkan wallet atau menandatangani apa pun.",
    nl: "Voer een openbaar adres in. Je hoeft geen wallet te verbinden of iets te ondertekenen.",
    fr: "Saisissez une adresse publique. Aucune connexion de portefeuille ni signature n’est nécessaire.",
  },
  "Solana mainnet address": {
    id: "Alamat mainnet Solana",
    nl: "Solana-mainnetadres",
    fr: "Adresse du réseau principal Solana",
  },
  "Paste a wallet address": {
    id: "Tempel alamat wallet",
    nl: "Plak een walletadres",
    fr: "Collez une adresse de portefeuille",
  },
  "Allow PublicNode to read this address. Its Solana RPC receives the wallet address and my IP address.": {
    id: "Izinkan PublicNode membaca alamat ini. RPC Solana miliknya menerima alamat wallet dan alamat IP saya.",
    nl: "PublicNode mag dit adres uitlezen. De Solana-RPC van PublicNode ontvangt het walletadres en mijn IP-adres.",
    fr: "J’autorise PublicNode à lire cette adresse. Son RPC Solana reçoit l’adresse du portefeuille et mon adresse IP.",
  },
  "Starting…": {
    id: "Memulai…",
    nl: "Starten…",
    fr: "Démarrage…",
  },
  "Start browser watch": {
    id: "Mulai pantau di browser",
    nl: "Volgen in deze browser",
    fr: "Démarrer le suivi dans ce navigateur",
  },
  "Start watching": {
    id: "Mulai pantau",
    nl: "Volgen starten",
    fr: "Démarrer le suivi",
  },
  "Public amount alerts": {
    id: "Peringatan nominal publik",
    nl: "Meldingen over zichtbare bedragen",
    fr: "Alertes de montant public",
  },
  "Enable alerts on a watched wallet to start your inbox.": {
    id: "Aktifkan peringatan pada wallet yang dipantau untuk mulai menerima pemberitahuan.",
    nl: "Schakel meldingen in voor een gevolgde wallet om berichten te ontvangen.",
    fr: "Activez les alertes d’un portefeuille suivi pour recevoir des notifications.",
  },
  "New finalized public SOL withdrawals will appear here.": {
    id: "Penarikan SOL publik baru yang sudah final akan muncul di sini.",
    nl: "Nieuwe definitief bevestigde openbare SOL-opnames verschijnen hier.",
    fr: "Les nouveaux retraits publics de SOL finalisés apparaîtront ici.",
  },
  "Rings activity": {
    id: "Aktivitas Rings",
    nl: "Rings-activiteit",
    fr: "Activité Rings",
  },
  "No Rings activity found in the transactions checked.": {
    id: "Tidak ada aktivitas Rings pada transaksi yang diperiksa.",
    nl: "Geen Rings-activiteit gevonden in de gecontroleerde transacties.",
    fr: "Aucune activité Rings trouvée dans les transactions vérifiées.",
  },
  "Finalized Rings transactions referencing this address appear here.": {
    id: "Transaksi Rings yang sudah final dan memuat alamat ini muncul di sini.",
    nl: "Definitief bevestigde Rings-transacties die dit adres vermelden, verschijnen hier.",
    fr: "Les transactions Rings finalisées qui mentionnent cette adresse apparaissent ici.",
  },
  "Explain with Venice": {
    id: "Jelaskan dengan Venice",
    nl: "Uitleg via Venice",
    fr: "Expliquer avec Venice",
  },
  "Amount encrypted": {
    id: "Jumlah terenkripsi",
    nl: "Versleuteld bedrag",
    fr: "Montant chiffré",
  },
  "Unverified": {
    id: "Belum terverifikasi",
    nl: "Ongeverifieerd",
    fr: "Non vérifié",
  },
  "Network fee": {
    id: "Biaya jaringan",
    nl: "Netwerkkosten",
    fr: "Frais de réseau",
  },
  "Agent offline. Reconnecting…": {
    id: "Agen offline. Menyambung kembali…",
    nl: "Agent offline. Verbinding herstellen…",
    fr: "Agent hors ligne. Reconnexion…",
  },
  "This browser checks the latest 12 finalized transactions and follows new activity while this tab is visible. Reopen it within 24 hours to catch up. Stop watching to clear the address, activity and alerts from this browser.": {
    id: "Browser ini memeriksa 12 transaksi final terbaru dan memantau aktivitas selama tab terlihat. Buka kembali dalam 24 jam untuk mengejar riwayat. Hentikan pemantauan untuk menghapus alamat, aktivitas, dan peringatan dari browser.",
    nl: "Deze browser controleert de 12 recentste definitieve transacties en volgt nieuwe activiteit zolang dit tabblad zichtbaar is. Open het binnen 24 uur opnieuw om bij te werken. Stop het volgen om adres, activiteit en meldingen uit deze browser te wissen.",
    fr: "Ce navigateur vérifie les 12 dernières transactions finalisées et suit l’activité tant que cet onglet est visible. Rouvrez-le dans les 24 heures pour rattraper l’historique. Arrêtez le suivi pour effacer l’adresse, l’activité et les alertes du navigateur.",
  },
  "The agent starts with the latest 12 finalized transactions, then checks new activity in the background for 24 hours. Return in this browser to read your inbox. You can start a new watch after it expires.": {
    id: "Agen memulai dari 12 transaksi final terbaru, lalu memeriksa aktivitas di latar selama 24 jam. Kembali ke browser ini untuk membaca pemberitahuan. Setelah kedaluwarsa, Anda bisa memulai pemantauan baru.",
    nl: "De agent begint met de 12 recentste definitieve transacties en volgt nieuwe activiteit 24 uur op de achtergrond. Bekijk je meldingen in deze browser. Na afloop kun je opnieuw beginnen.",
    fr: "L’agent commence par les 12 dernières transactions finalisées, puis suit l’activité en arrière-plan pendant 24 heures. Revenez dans ce navigateur pour lire les alertes. Vous pourrez relancer le suivi à son expiration.",
  },
  "Playground": {
    id: "Ruang uji",
    nl: "Proefomgeving",
    fr: "Espace de test",
  },
  "Run a live pre-trade check": {
    id: "Periksa langsung sebelum trading",
    nl: "Een live controle vóór een transactie uitvoeren",
    fr: "Vérifier en direct avant une transaction",
  },
  "Use your own target or load an example to see the verdict and the checks behind it.": {
    id: "Masukkan target sendiri atau muat contoh untuk melihat hasil dan dasar pemeriksaannya.",
    nl: "Voer je eigen doel in of laad een voorbeeld om het resultaat en de controles erachter te bekijken.",
    fr: "Saisissez votre propre cible ou chargez un exemple pour voir le résultat et les vérifications effectuées.",
  },
  "Trade request": {
    id: "Permintaan transaksi",
    nl: "Transactieverzoek",
    fr: "Demande de transaction",
  },
  "Load an example": {
    id: "Muat contoh",
    nl: "Voorbeeld laden",
    fr: "Charger un exemple",
  },
  "Flagged metadata": {
    id: "Metadata bermasalah",
    nl: "Gemarkeerde metadata",
    fr: "Métadonnées signalées",
  },
  "Token address or dApp URL": {
    id: "Alamat token atau URL dApp",
    nl: "Tokenadres of dApp-URL",
    fr: "Adresse du jeton ou URL de la dApp",
  },
  "Intended action": {
    id: "Tindakan yang direncanakan",
    nl: "Beoogde handeling",
    fr: "Action prévue",
  },
  "Buy / Swap": {
    id: "Beli / tukar",
    nl: "Kopen / ruilen",
    fr: "Acheter / échanger",
  },
  "Approve Spender": {
    id: "Beri izin pembelanja",
    nl: "Uitgavemachtiging verlenen",
    fr: "Autoriser un tiers à dépenser",
  },
  "Sell / Exit": {
    id: "Jual / keluar",
    nl: "Verkopen / uitstappen",
    fr: "Vendre / sortir",
  },
  "Contract Call": {
    id: "Panggil kontrak",
    nl: "Contract aanroepen",
    fr: "Appeler un contrat",
  },
  "Optional": {
    id: "Opsional",
    nl: "Optioneel",
    fr: "Facultatif",
  },
  "Untrusted context": {
    id: "Konteks yang belum tepercaya",
    nl: "Niet-vertrouwde context",
    fr: "Contexte non fiable",
  },
  "Token bio, social post, or webpage text": {
    id: "Bio token, postingan, atau teks situs web",
    nl: "Tokenbeschrijving, socialmediabericht of webtekst",
    fr: "Description du jeton, publication ou texte d’une page web",
  },
  "Checking target…": {
    id: "Memeriksa target…",
    nl: "Doel controleren…",
    fr: "Vérification de la cible…",
  },
  "Run safety check": {
    id: "Jalankan pemeriksaan",
    nl: "Veiligheidscontrole starten",
    fr: "Lancer la vérification",
  },
  "Guard response": {
    id: "Hasil pemeriksaan",
    nl: "Resultaat van de controle",
    fr: "Résultat du contrôle",
  },
  "Ready to check": {
    id: "Siap diperiksa",
    nl: "Klaar voor controle",
    fr: "Prêt à vérifier",
  },
  "Run a check to get a risk score, flagged signals, and response JSON.": {
    id: "Jalankan pemeriksaan untuk melihat skor risiko, peringatan, dan respons JSON.",
    nl: "Start een controle voor de risicoscore, signalen en het JSON-antwoord.",
    fr: "Lancez une vérification pour obtenir le score de risque, les alertes et la réponse JSON.",
  },
  "Integration": {
    id: "Integrasi",
    nl: "Integratie",
    fr: "Intégration",
  },
  "Connect SolShield MCP": {
    id: "Hubungkan SolShield MCP",
    nl: "SolShield MCP verbinden",
    fr: "Connecter SolShield MCP",
  },
  "Use the remote endpoint with any client that supports Streamable HTTP.": {
    id: "Gunakan endpoint dengan klien apa pun yang mendukung Streamable HTTP.",
    nl: "Gebruik het endpoint met elke client die Streamable HTTP ondersteunt.",
    fr: "Utilisez le point d’accès avec tout client compatible avec Streamable HTTP.",
  },
  "Copy snippet": {
    id: "Salin cuplikan kode",
    nl: "Codefragment kopiëren",
    fr: "Copier l’extrait",
  },
  "Copied": {
    id: "Disalin",
    nl: "Gekopieerd",
    fr: "Copié",
  },
  "Read-only by design": {
    id: "Dirancang hanya untuk membaca",
    nl: "Alleen-lezen ontworpen",
    fr: "Conçu pour la lecture seule",
  },
  "Tools": {
    id: "Alat",
    nl: "Tools",
    fr: "Outils",
  },
  "Check the trade": {
    id: "Periksa transaksi",
    nl: "Controleer de transactie",
    fr: "Vérifiez la transaction",
  },
  "before your agent signs.": {
    id: "sebelum agen Anda menandatangani.",
    nl: "voordat je agent tekent.",
    fr: "avant que votre agent ne signe.",
  },
  "Give your trading agent a read-only safety check for risky contracts, phishing domains, and prompt injection in token metadata.": {
    id: "Beri agen trading Anda pemeriksaan hanya-baca untuk kontrak berisiko, domain phishing, dan injeksi prompt pada metadata token.",
    nl: "Laat je handelsagent risicovolle contracten, phishingdomeinen en promptinjectie in tokenmetadata controleren met alleen-lezen-toegang.",
    fr: "Offrez à votre agent de trading une vérification en lecture seule des contrats à risque, des domaines de phishing et des injections de prompt dans les métadonnées.",
  },
  "Try the simulator": {
    id: "Coba simulator",
    nl: "Probeer de simulator",
    fr: "Essayer le simulateur",
  },
  "Connect via MCP": {
    id: "Hubungkan lewat MCP",
    nl: "Verbinden via MCP",
    fr: "Se connecter via MCP",
  },
  "No private keys required": {
    id: "Tidak perlu kunci pribadi",
    nl: "Geen privésleutels nodig",
    fr: "Aucune clé privée requise",
  },
  "Illustrative example": {
    id: "Contoh ilustrasi",
    nl: "Voorbeeld",
    fr: "Exemple illustratif",
  },
  "read-only tools": {
    id: "alat hanya-baca",
    nl: "tools met leestoegang",
    fr: "outils en lecture seule",
  },
  "How to act on a verdict": {
    id: "Menindaklanjuti hasil pemeriksaan",
    nl: "Wat te doen met een resultaat",
    fr: "Comment réagir au résultat",
  },
  "View server source": {
    id: "Lihat kode sumber server",
    nl: "Broncode van de server",
    fr: "Voir le code source du serveur",
  },
  "Back to BuildCheck": {
    id: "Kembali ke BuildCheck",
    nl: "Terug naar BuildCheck",
    fr: "Retour à BuildCheck",
  },
  "Check a trade in one call or inspect a specific signal.": {
    id: "Periksa transaksi dalam satu panggilan atau tinjau satu sinyal khusus.",
    nl: "Controleer een transactie met één aanroep of bekijk één specifiek signaal.",
    fr: "Vérifiez une transaction en un appel ou examinez un signal en particulier.",
  },
  "Paste a wallet. Ask anything.": {
    id: "Tempel wallet. Tanya apa saja.",
    nl: "Plak een wallet. Vraag wat je wilt.",
    fr: "Collez un portefeuille. Posez vos questions.",
  },
  "See who can still take your tokens, explained in plain words. No wallet connection needed.": {
    id: "Lihat siapa yang masih bisa mengambil token Anda, dijelaskan dengan bahasa sederhana. Tidak perlu menghubungkan wallet.",
    nl: "Zie wie je tokens nog kan pakken, uitgelegd in gewone taal. Je hoeft geen wallet te verbinden.",
    fr: "Voyez qui peut encore prendre vos jetons, expliqué simplement. Aucune connexion de portefeuille nécessaire.",
  },
  "We send the address to blockchain providers and GoPlus to look up permissions. The AI sees the results and your question, never the address. SolShield doesn’t store the chat.": {
    id: "Kami mengirim alamat ke penyedia data blockchain dan GoPlus untuk mencari izin. AI hanya melihat hasil dan pertanyaan Anda, bukan alamatnya. SolShield tidak menyimpan percakapan.",
    nl: "We sturen het adres naar blockchainproviders en GoPlus om machtigingen op te zoeken. De AI ziet de resultaten en je vraag, nooit het adres. SolShield bewaart het gesprek niet.",
    fr: "Nous envoyons l’adresse à des fournisseurs blockchain et à GoPlus pour trouver les autorisations. L’IA voit les résultats et votre question, jamais l’adresse. SolShield n’enregistre pas la conversation.",
  },
  "When you paste a link, we check it with GoPlus, open the page for you, and the AI reads the start of it.": {
    id: "Saat Anda menempelkan link, kami memeriksanya lewat GoPlus, membukakan halamannya, dan AI membaca bagian awalnya.",
    nl: "Als je een link plakt, controleren we die via GoPlus, openen we de pagina voor je en leest de AI het begin ervan.",
    fr: "Lorsque vous collez un lien, nous le vérifions avec GoPlus, nous ouvrons la page pour vous et l’IA en lit le début.",
  },
  "Wallets, tokens, links, transactions and screenshots, explained in plain words. No wallet connection needed.": {
    id: "Dompet, token, link, transaksi, dan tangkapan layar, dijelaskan dengan bahasa sederhana. Tanpa menghubungkan dompet.",
    nl: "Wallets, tokens, links, transacties en schermafbeeldingen, uitgelegd in gewone taal. Je hoeft geen wallet te verbinden.",
    fr: "Portefeuilles, tokens, liens, transactions et captures d’écran, expliqués simplement. Aucun portefeuille à connecter.",
  },
  "When you send a screenshot, the AI sees the whole picture. Cut out anything private first. We don’t store it.": {
    id: "Saat Anda mengirim tangkapan layar, AI melihat seluruh gambarnya. Potong dulu bagian yang pribadi. Kami tidak menyimpannya.",
    nl: "Als je een schermafbeelding stuurt, ziet de AI de hele afbeelding. Knip privégegevens er eerst uit. Wij bewaren hem niet.",
    fr: "Lorsque vous envoyez une capture d’écran, l’IA voit toute l’image. Retirez d’abord ce qui est privé. Nous ne la conservons pas.",
  },
  "Early version": {
    id: "Versi awal",
    nl: "Vroege versie",
    fr: "Version préliminaire",
  },
  "When you follow money, we ask public indexes about every wallet it passed. Names of exchanges come from public lists.": {
    id: "Saat kamu mengikuti uang, kami menanyakan setiap wallet yang dilewati ke indeks publik. Nama bursa berasal dari daftar publik.",
    nl: "Als je geld volgt, vragen we openbare indexen naar elke wallet op de route. Namen van beurzen komen uit openbare lijsten.",
    fr: "Quand vous suivez de l’argent, nous interrogeons des index publics sur chaque wallet traversé. Les noms des plateformes viennent de listes publiques.",
  },
  "Automated checks can miss risks. Always read what your wallet shows before you sign.": {
    id: "Pemeriksaan otomatis bisa melewatkan risiko. Selalu baca apa yang ditampilkan wallet sebelum menandatangani.",
    nl: "Automatische controles kunnen risico’s missen. Lees altijd wat je wallet toont voordat je ondertekent.",
    fr: "Les vérifications automatiques peuvent manquer des risques. Lisez toujours ce qu’affiche votre portefeuille avant de signer.",
  },
} satisfies Record<string, Record<Exclude<SiteLanguage, "en">, string>>;

export function useToolText() {
  const { lang } = useSiteLanguage();
  return (text: string, ...values: (string | number)[]) => lang !== "en" && Object.hasOwn(copy, text)
    ? copy[text as keyof typeof copy][lang] : toolMessage(lang, text, ...values);
}

export function ToolText({ text }: { text: keyof typeof copy }) {
  return useToolText()(text);
}

export function GuideText({ children, ...translation }: { children: ReactNode } & Record<Exclude<SiteLanguage, "en">, string>) {
  const { lang } = useSiteLanguage();
  return lang === "en" ? children : translation[lang];
}
