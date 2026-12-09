import type { SiteLanguage } from "@/lib/site-language";

const studioCopy = {
  "Before you sign": { id: "Sebelum tanda tangan", nl: "Vóór je tekent", fr: "Avant de signer" },
  "Assets out": { id: "Aset keluar", nl: "Uitgaande activa", fr: "Actifs sortants" },
  "Assets in": { id: "Aset masuk", nl: "Inkomende activa", fr: "Actifs entrants" },
  "Permission changes": { id: "Perubahan izin", nl: "Gewijzigde machtigingen", fr: "Changements d’autorisation" },
  "Wallet reviewed": { id: "Wallet yang diperiksa", nl: "Gecontroleerde wallet", fr: "Portefeuille examiné" },
  "Showing the fee payer’s balances. Add a signer address to review a different wallet.": { id: "Saldo ditampilkan dari sisi pembayar biaya. Isi alamat penanda tangan untuk memeriksa wallet lain.", nl: "De saldi zijn die van de betaler. Geef een adres van een ondertekenaar op om een andere wallet te bekijken.", fr: "Les soldes sont ceux du payeur. Indiquez l’adresse du signataire pour examiner un autre portefeuille." },
  "Simulated wallet balance changes": { id: "Perubahan saldo dari simulasi", nl: "Gesimuleerde saldowijzigingen", fr: "Variations de solde simulées" },
  "Requested transfers decoded from instructions": { id: "Permintaan transfer yang terbaca dari instruksi", nl: "Aangevraagde transfers uit instructies", fr: "Transferts demandés, lus dans les instructions" },
  "Simulation failed. Showing decoded instructions.": { id: "Simulasi gagal. Hasil di bawah berasal dari instruksi.", nl: "Simulatie mislukt. De resultaten komen uit de instructies.", fr: "La simulation a échoué. Les résultats proviennent des instructions." },
  "RPC simulation unavailable. Showing decoded instructions.": { id: "Simulasi RPC tidak tersedia. Hasil di bawah berasal dari instruksi.", nl: "RPC-simulatie niet beschikbaar. De resultaten komen uit de instructies.", fr: "Simulation RPC indisponible. Les résultats proviennent des instructions." },
  "Some effects could not be verified.": { id: "Sebagian efek belum bisa dipastikan.", nl: "Sommige effecten konden niet worden geverifieerd.", fr: "Certains effets restent à vérifier." },
  "No matching change observed.": { id: "Tidak terlihat perubahan yang sesuai.", nl: "Geen passende wijziging waargenomen.", fr: "Aucun changement correspondant observé." },
  "No amount verified yet.": { id: "Belum ada jumlah yang terverifikasi.", nl: "Nog geen bedrag geverifieerd.", fr: "Aucun montant vérifié pour le moment." },
  "No permission change identified in the reviewed data.": { id: "Tidak ditemukan perubahan izin pada data yang ditinjau.", nl: "Geen machtigingswijziging gevonden in de bekeken gegevens.", fr: "Aucun changement d’autorisation identifié dans les données examinées." },
  "Grant spending permission": { id: "Memberi izin belanja token", nl: "Machtiging om tokens uit te geven", fr: "Autoriser la dépense de jetons" },
  "Revoke spending permission": { id: "Mencabut izin belanja token", nl: "Uitgavemachtiging intrekken", fr: "Révoquer l’autorisation de dépense" },
  "Close token account": { id: "Menutup akun token", nl: "Tokenrekening sluiten", fr: "Fermer le compte de jetons" },
  "Change authority": { id: "Mengubah wewenang", nl: "Bevoegdheid wijzigen", fr: "Modifier l’autorité" },
  "Token mint authority": { id: "Wewenang mencetak token", nl: "Bevoegdheid om tokens te maken", fr: "Autorité d’émission" },
  "Token freeze authority": { id: "Wewenang membekukan akun token", nl: "Bevoegdheid om tokenrekeningen te bevriezen", fr: "Autorité de gel" },
  "Token account owner": { id: "Pemilik akun token", nl: "Eigenaar van de tokenrekening", fr: "Propriétaire du compte de jetons" },
  "Token account close authority": { id: "Wewenang menutup akun token", nl: "Sluitbevoegdheid voor tokenrekening", fr: "Autorité de fermeture du compte" },
  "Authority removed": { id: "Wewenang dicabut", nl: "Bevoegdheid ingetrokken", fr: "Autorité révoquée" },
  "Token account or mint": { id: "Akun token atau mint", nl: "Tokenrekening of mint", fr: "Compte de jetons ou mint" },
  "Receiving address": { id: "Alamat penerima", nl: "Ontvangstadres", fr: "Adresse destinataire" },
  "Sending address": { id: "Alamat pengirim", nl: "Afzenderadres", fr: "Adresse d’envoi" },
  "Affected account": { id: "Akun yang terdampak", nl: "Betrokken rekening", fr: "Compte concerné" },
  "Granted to": { id: "Diberikan kepada", nl: "Verleend aan", fr: "Accordée à" },
  "New authority": { id: "Pemegang wewenang baru", nl: "Nieuwe bevoegde partij", fr: "Nouvelle autorité" },
  "Rent refund goes to": { id: "Dana akun dikembalikan ke", nl: "Huurteruggave gaat naar", fr: "Remboursement du dépôt vers" },
  "Address unresolved": { id: "Alamat belum terbaca", nl: "Adres niet vastgesteld", fr: "Adresse non résolue" },
  "Amount unresolved": { id: "Jumlah belum terbaca", nl: "Bedrag niet vastgesteld", fr: "Montant non résolu" },
  "Spending limit": { id: "Batas belanja", nl: "Uitgavelimiet", fr: "Plafond de dépense" },
  "raw token units": { id: "unit dasar token", nl: "basiseenheden van het token", fr: "unités brutes du jeton" },
  "Network fee": { id: "Biaya jaringan", nl: "Netwerkkosten", fr: "Frais réseau" },
  "Fee payer": { id: "Pembayar biaya", nl: "Betaler van kosten", fr: "Payeur des frais" },
  "Simulated SOL balance changes include any fee charged to the reviewed wallet.": { id: "Perubahan saldo SOL dari simulasi sudah mencakup biaya yang dibayar wallet ini.", nl: "Gesimuleerde SOL-saldowijzigingen zijn inclusief kosten voor deze wallet.", fr: "Les variations du solde SOL simulées incluent les frais débités de ce portefeuille." },
  "Run the audit again to review this input.": { id: "Jalankan audit lagi untuk meninjau input ini.", nl: "Voer de audit opnieuw uit voor deze invoer.", fr: "Relancez l’audit pour examiner cette saisie." },
  "Seen in simulation": { id: "Terlihat di simulasi", nl: "Waargenomen in simulatie", fr: "Observé en simulation" },
  "Read from instructions": { id: "Terbaca dari instruksi", nl: "Gelezen uit instructies", fr: "Lu dans les instructions" },
  "Requested transfers": { id: "Transfer yang diminta", nl: "Aangevraagde transfers", fr: "Transferts demandés" },
  "Please provide a Solana token Mint CA.": { id: "Masukkan alamat mint token Solana.", nl: "Voer het Solana-mintadres in.", fr: "Saisissez l’adresse de mint du jeton Solana." },
  "Invalid token mint length.": { id: "Panjang alamat mint token tidak valid.", nl: "Het mintadres heeft een ongeldige lengte.", fr: "La longueur de l’adresse de mint est incorrecte." },
  "Invalid JSON request body.": { id: "Isi permintaan JSON tidak valid.", nl: "De inhoud van het JSON-verzoek is ongeldig.", fr: "Le contenu JSON de la requête est invalide." },
  "Invalid Solana Token Mint address. Please paste a valid base58 SPL or Token-2022 CA.": { id: "Alamat mint token Solana tidak valid. Tempel alamat SPL atau Token-2022 dalam format base58.", nl: "Ongeldig Solana-mintadres. Plak een geldig SPL- of Token-2022-adres in base58-formaat.", fr: "Adresse de mint Solana invalide. Collez une adresse SPL ou Token-2022 valide au format base58." },
  "Failed to inspect Solana token mint.": { id: "Pemeriksaan mint token Solana gagal.", nl: "Het controleren van de Solana-mint is mislukt.", fr: "Échec de la vérification du mint Solana." },
  "Provide a serialized base64Transaction, Solana Action blinkUrl, or evmRequest payload to inspect.": { id: "Masukkan base64Transaction, blinkUrl Solana Action, atau isi evmRequest untuk diperiksa.", nl: "Geef een geserialiseerde base64Transaction, een Solana Action-blinkUrl of de inhoud van een evmRequest op.", fr: "Indiquez une base64Transaction sérialisée, une blinkUrl Solana Action ou le contenu d’une evmRequest à examiner." },
  "Parsed private intent: Swap {0} {1} -> {2} via Jupiter v1/v6 with {3}% max slippage, guarded by SolShield Policy PDA.": { id: "Permintaan pribadi dipahami: tukar {0} {1} ke {2} melalui Jupiter v1/v6 dengan batas perubahan harga {3}%, di bawah aturan PDA SolShield.", nl: "Privéverzoek verwerkt: ruil {0} {1} voor {2} via Jupiter v1/v6, met maximaal {3}% koersafwijking en de regels van de SolShield-PDA.", fr: "Demande privée interprétée : échanger {0} {1} contre {2} via Jupiter v1/v6 avec un écart de prix maximal de {3} %, sous le contrôle du PDA SolShield." },
  "Account {0} was not found on Solana Mainnet (it may not exist yet or lives on Devnet).": { id: "Akun {0} tidak ditemukan di Solana Mainnet. Akun mungkin belum ada atau berada di Devnet.", nl: "Account {0} is niet gevonden op Solana Mainnet. Het bestaat mogelijk nog niet of staat op Devnet.", fr: "Le compte {0} est introuvable sur Solana Mainnet. Il est peut-être sur Devnet ou n’existe pas encore." },
  "Address {0} is owned by {1}, not an SPL Token or Token-2022 Mint account. Paste a Token CA rather than a personal wallet.": { id: "Alamat {0} dimiliki oleh {1}. Masukkan alamat mint token SPL atau Token-2022, bukan alamat dompet pribadi.", nl: "Adres {0} is eigendom van {1}. Vul het mintadres van een SPL- of Token-2022-token in in plaats van een persoonlijk walletadres.", fr: "L’adresse {0} appartient à {1}. Saisissez l’adresse de mint d’un jeton SPL ou Token-2022 plutôt qu’une adresse de portefeuille personnel." },
  "Top-{0} wallets": { id: "{0} dompet terbesar", nl: "{0} grootste wallets", fr: "{0} principaux portefeuilles" },
  "Recorded Top-{0}": { id: "{0} terbesar yang tercatat", nl: "{0} grootste vastgelegd", fr: "{0} premiers relevés" },
  "Top-{0} sampled holders": { id: "{0} pemegang terbesar dalam sampel", nl: "{0} grootste houders in de steekproef", fr: "{0} principaux détenteurs de l’échantillon" },
  "Indexed balances": { id: "Saldo terindeks", nl: "Geïndexeerde saldi", fr: "Soldes indexés" },
  "Pool filter unrecorded": { id: "Filter pool tidak tercatat", nl: "Poolfilter niet vastgelegd", fr: "Filtre des pools non enregistré" },
  "Holder coverage unavailable": { id: "Cakupan data pemegang tidak tersedia", nl: "Dekking van houdergegevens onbekend", fr: "Couverture des détenteurs indisponible" },
  "Holder ownership unavailable": { id: "Data kepemilikan tidak tersedia", nl: "Gegevens over eigendom ontbreken", fr: "Données de propriété indisponibles" },
  "Known DEX reserves {0}% excluded": { id: "Cadangan DEX teridentifikasi sebesar {0}% dikecualikan", nl: "Bekende DEX-reserves van {0}% uitgesloten", fr: "Réserves DEX identifiées exclues : {0} %" },
  "Excl. vaults {0}% · burn {1}%": { id: "Dikecualikan: brankas {0}% · pembakaran {1}%", nl: "Uitgesloten: kluizen {0}% · verbrand {1}%", fr: "Exclus : coffres {0} % · jetons brûlés {1} %" },
  "Mint Authority Still Active": { id: "Wewenang mencetak token masih aktif", nl: "Uitgiftebevoegdheid nog actief", fr: "Autorité d’émission toujours active" },
  "Freeze Authority Active (Blacklist Risk)": { id: "Wewenang membekukan token masih aktif (risiko pemblokiran)", nl: "Bevriezingsbevoegdheid actief (risico op een blokkade)", fr: "Autorité de gel active (risque de blocage)" },
  "Token-2022 Permanent Delegate Enabled": { id: "Delegasi permanen Token-2022 aktif", nl: "Permanente Token-2022-delegatie ingeschakeld", fr: "Délégation permanente Token-2022 activée" },
  "Token-2022 Custom TransferHook Program": { id: "Program TransferHook khusus Token-2022", nl: "Aangepast Token-2022-TransferHook-programma", fr: "Programme TransferHook personnalisé de Token-2022" },
  "Transfer Fee Tax ({0}%)": { id: "Biaya transfer ({0}%)", nl: "Overdrachtskosten ({0}%)", fr: "Frais de transfert ({0} %)" },
  "New Holder Accounts Default to Frozen": { id: "Akun pemegang baru dibekukan secara bawaan", nl: "Nieuwe houderaccounts zijn standaard bevroren", fr: "Les nouveaux comptes de détenteurs sont gelés par défaut" },
  "Non-Transferable Token Extension": { id: "Ekstensi token yang tidak dapat ditransfer", nl: "Extensie voor niet-overdraagbare tokens", fr: "Extension de jeton non transférable" },
  "Mint Close Authority Present": { id: "Ada wewenang menutup mint", nl: "Bevoegdheid tot sluiten van mint aanwezig", fr: "Une autorité peut clôturer le mint" },
  "Token-2022 Transfers Currently PAUSED": { id: "Transfer Token-2022 sedang dijeda", nl: "Overdrachten van Token-2022 momenteel gepauzeerd", fr: "Transferts Token-2022 actuellement suspendus" },
  "Token-2022 Pausable Authority Active": { id: "Wewenang menjeda Token-2022 aktif", nl: "Bevoegdheid tot pauzeren van Token-2022 actief", fr: "Autorité de suspension Token-2022 active" },
  "High Top-5 Concentration ({0}%)": { id: "Konsentrasi tinggi pada 5 terbesar ({0}%)", nl: "Hoge concentratie in de top 5 ({0}%)", fr: "Forte concentration dans les 5 premiers ({0} %)" },
  "Elevated Top-5 Concentration ({0}%)": { id: "Konsentrasi cukup tinggi pada 5 terbesar ({0}%)", nl: "Verhoogde concentratie in de top 5 ({0}%)", fr: "Concentration élevée dans les 5 premiers ({0} %)" },
  "Dynamic Wrapped Native Supply": { id: "Pasokan token asli terbungkus berubah-ubah", nl: "Variabele voorraad van ingepakte native tokens", fr: "Offre variable du jeton natif enveloppé" },
  "Zero Circulating Supply": { id: "Tidak ada token beredar", nl: "Geen tokens in omloop", fr: "Aucun jeton en circulation" },
  "inspect top holder distribution": { id: "periksa sebaran pemegang terbesar", nl: "controleer de verdeling van de grootste houders", fr: "vérifier la répartition des principaux détenteurs" },
  "HIGH RUG / HONEYPOT RISK DETECTED: {0}. Exercise extreme caution before buying or interacting with this token.": { id: "Risiko tinggi rug pull atau jebakan penjualan terdeteksi: {0}. Berhati-hatilah sebelum membeli atau berinteraksi dengan token ini.", nl: "Hoog risico op een rug pull of verkoopval: {0}. Wees uiterst voorzichtig voordat je dit token koopt of gebruikt.", fr: "Risque élevé de rug pull ou de piège à la revente : {0}. Faites preuve d’une grande prudence avant tout achat ou toute interaction." },
  "Moderate caution: Mint/Freeze safety checks passed or partial warnings flagged ({0}). Verify if the #1 account belongs to a decentralized liquidity pool.": { id: "Perlu kewaspadaan: pemeriksaan wewenang cetak dan pembekuan lulus atau menghasilkan sebagian peringatan ({0}). Periksa apakah akun terbesar merupakan pool likuiditas terdesentralisasi.", nl: "Voorzichtigheid geboden: de controles op uitgifte en bevriezing zijn geslaagd of leverden deels waarschuwingen op ({0}). Controleer of de grootste rekening van een decentrale liquiditeitspool is.", fr: "Prudence : les contrôles d’émission et de gel ont abouti ou émis des alertes partielles ({0}). Vérifiez si le premier compte appartient à un pool de liquidité décentralisé." },
  "Verified canonical {0} ({1}) issued by {2}: {3}": { id: "Aset resmi {0} ({1}) terverifikasi, diterbitkan oleh {2}. {3}", nl: "Officieel activum {0} ({1}) geverifieerd, uitgegeven door {2}. {3}", fr: "Actif officiel {0} ({1}) vérifié, émis par {2}. {3}" },
  "Canonical Circle USDC on Solana. Active mint and freeze authorities are expected for fiat-backed issuance and regulatory compliance rather than rug-pull risk.": { id: "USDC resmi Circle di Solana. Wewenang cetak dan pembekuan digunakan untuk penerbitan dengan cadangan fiat dan kepatuhan.", nl: "Officiële Circle-USDC op Solana. Uitgifte- en bevriezingsrechten horen bij de dekking in fiatgeld en het naleven van regels.", fr: "USDC officiel de Circle sur Solana. Les droits d’émission et de gel servent à l’émission adossée à des réserves en monnaie fiduciaire et à la conformité." },
  "Canonical Tether USDT on Solana. Active mint and freeze authorities are maintained by Tether for reserve issuance and compliance enforcement.": { id: "USDT resmi Tether di Solana. Tether memegang wewenang cetak dan pembekuan untuk penerbitan berbasis cadangan dan kepatuhan.", nl: "Officieel Tether-USDT op Solana. Tether behoudt uitgifte- en bevriezingsrechten voor uitgifte met reserves en naleving van regels.", fr: "USDT officiel de Tether sur Solana. Tether conserve les droits d’émission et de gel pour la gestion des réserves et la conformité." },
  "Canonical PayPal USD (Token-2022). Mint, freeze, PermanentDelegate, and TransferHook extensions are NYDFS-regulated issuer compliance controls.": { id: "PayPal USD resmi (Token-2022). Wewenang mencetak dan membekukan serta ekstensi PermanentDelegate dan TransferHook merupakan kendali kepatuhan penerbit dalam pengawasan NYDFS.", nl: "Officiële PayPal USD (Token-2022). Mint-, bevriezings-, PermanentDelegate- en TransferHook-functies zijn nalevingsmaatregelen onder NYDFS-toezicht.", fr: "PayPal USD officiel (Token-2022). Les fonctions d’émission, de gel, PermanentDelegate et TransferHook sont des contrôles de conformité de l’émetteur encadrés par le NYDFS." },
  "Canonical Circle EURC on Solana. Active mint and freeze authorities belong to Circle's regulated euro reserve operations.": { id: "EURC resmi Circle di Solana. Wewenang mencetak dan membekukan digunakan dalam pengelolaan cadangan euro Circle yang diatur.", nl: "Officieel Circle-EURC op Solana. Uitgifte- en bevriezingsrechten vallen onder het gereguleerde beheer van de euroreserves van Circle.", fr: "EURC officiel de Circle sur Solana. Les droits d’émission et de gel relèvent de la gestion réglementée des réserves en euros de Circle." },
  "Canonical USDS on Solana. Protocol-managed mint and compliance authorities are expected.": { id: "USDS resmi di Solana. Protokol mengelola wewenang penerbitan dan kepatuhan sebagaimana mestinya.", nl: "Officiële USDS op Solana. Het protocol beheert zoals verwacht de uitgifte- en nalevingsbevoegdheden.", fr: "USDS officiel sur Solana. Le protocole gère les autorisations d’émission et de conformité prévues." },
  "Canonical Native Wrapped SOL mint on Solana. Supply reflects wrapped lamport accounts dynamically.": { id: "Mint Wrapped SOL resmi di Solana. Pasokan berubah mengikuti saldo lamport di akun terkait.", nl: "Officiële Wrapped SOL-mint op Solana. De voorraad volgt dynamisch de lamports in de bijbehorende accounts.", fr: "Mint Wrapped SOL officiel sur Solana. L’offre varie en fonction des lamports des comptes enveloppés." },
  "Canonical JitoSOL liquid staking token. Mint authority is controlled by the audited SPL Stake Pool program for deposits and epoch rewards.": { id: "JitoSOL resmi untuk staking likuid. Program SPL Stake Pool yang diaudit mengendalikan penerbitan untuk setoran dan imbalan tiap epoch.", nl: "Officieel JitoSOL-token voor liquide staking. Het gecontroleerde SPL Stake Pool-programma beheert de uitgifte voor stortingen en beloningen per epoch.", fr: "Jeton officiel de staking liquide JitoSOL. Le programme audité SPL Stake Pool contrôle l’émission pour les dépôts et les récompenses par époque." },
  "Canonical Marinade mSOL liquid staking token. Mint authority is governed by Marinade's on-chain staking program.": { id: "mSOL resmi Marinade untuk staking likuid. Program staking Marinade di blockchain mengendalikan penerbitannya.", nl: "Officieel Marinade-mSOL-token voor liquide staking. Het stakingprogramma van Marinade op de blockchain beheert de uitgifte.", fr: "Jeton officiel de staking liquide mSOL de Marinade. Le programme de staking de Marinade sur la blockchain régit l’émission." },
  "LIVE": {
    "id": "LANGSUNG",
    "nl": "LIVE",
    "fr": "EN DIRECT"
  },
  "SYNCING...": {
    "id": "MENYINKRONKAN…",
    "nl": "BEZIG MET SYNCHRONISEREN…",
    "fr": "SYNCHRONISATION…"
  },
  "Querying On-Chain Mint...": {
    "id": "Memeriksa mint di blockchain…",
    "nl": "Mint op de blockchain opzoeken…",
    "fr": "Vérification du mint sur la blockchain…"
  },
  "Scan Token CA": {
    "id": "Periksa alamat token",
    "nl": "Tokenadres controleren",
    "fr": "Examiner l’adresse du jeton"
  },
  "Loading audited tokens...": {
    "id": "Memuat token yang telah diperiksa…",
    "nl": "Gecontroleerde tokens laden…",
    "fr": "Chargement des jetons examinés…"
  },
  "Paste any Solana Token Mint CA above to run a live on-chain audit.": {
    "id": "Tempel alamat mint token Solana di atas untuk memeriksa data blockchain terkini.",
    "nl": "Plak hierboven een Solana-mintadres om de actuele gegevens op de blockchain te controleren.",
    "fr": "Collez ci-dessus une adresse de mint Solana pour vérifier les données actuelles sur la blockchain."
  },
  "Describe your swap in plain English. Venice AI parses your intent and validates it against your Anchor SecurityPolicy PDA before routing via Jupiter.": {
    "id": "Jelaskan pertukaran yang diinginkan dalam bahasa Inggris sederhana. Venice AI memeriksa permintaan Anda terhadap PDA SecurityPolicy Anchor sebelum meneruskannya melalui Jupiter.",
    "nl": "Beschrijf je ruil in eenvoudig Engels. Venice AI controleert je verzoek aan de hand van je Anchor SecurityPolicy-PDA voordat het via Jupiter wordt doorgestuurd.",
    "fr": "Décrivez votre échange en anglais simple. Venice AI vérifie votre demande au regard du PDA SecurityPolicy d’Anchor avant de l’acheminer via Jupiter."
  },
  "Configure spend caps, risk thresholds, and an emergency lock flag for the Devnet program on your wallet's SecurityPolicy PDA.": {
    "id": "Atur batas pengeluaran, ambang risiko, dan kunci darurat untuk program Devnet pada PDA SecurityPolicy dompet Anda.",
    "nl": "Stel bestedingslimieten, risicodrempels en de noodvergrendeling voor het Devnet-programma in via de SecurityPolicy-PDA van je wallet.",
    "fr": "Réglez les plafonds de dépense, les seuils de risque et le verrouillage d’urgence du programme Devnet dans le PDA SecurityPolicy de votre portefeuille."
  },
  "Building Guarded Swap...": {
    "id": "Menyiapkan pertukaran dengan pemeriksaan…",
    "nl": "Beveiligde ruil voorbereiden…",
    "fr": "Préparation de l’échange contrôlé…"
  },
  "Compile Guarded Intent": {
    "id": "Siapkan permintaan pertukaran",
    "nl": "Beveiligde ruil voorbereiden",
    "fr": "Préparer l’échange contrôlé"
  },
  "ACTIONS.JSON READY · /API/ACTIONS/AUDIT-SWAP": {
    "id": "ACTIONS.JSON SIAP · /API/ACTIONS/AUDIT-SWAP",
    "nl": "ACTIONS.JSON GEREED · /API/ACTIONS/AUDIT-SWAP",
    "fr": "ACTIONS.JSON PRÊT · /API/ACTIONS/AUDIT-SWAP"
  },
  "Vault Locked": {
    "id": "Brankas terkunci",
    "nl": "Kluis vergrendeld",
    "fr": "Coffre verrouillé"
  },
  "IX Calls": {
    "id": "panggilan instruksi",
    "nl": "instructieaanroepen",
    "fr": "appels d’instructions"
  },
  "ANCHOR PDA GUARD": {
    "id": "PERLINDUNGAN PDA ANCHOR",
    "nl": "ANCHOR PDA-BEWAKING",
    "fr": "PROTECTION DU PDA ANCHOR"
  },
  "LOCKED": {
    "id": "TERKUNCI",
    "nl": "VERGRENDELD",
    "fr": "VERROUILLÉ"
  },
  "BLOCKED": {
    "id": "DIBLOKIR",
    "nl": "GEBLOKKEERD",
    "fr": "BLOQUÉ"
  },
  "PASS (Within Policy)": {
    "id": "Lolos (sesuai kebijakan)",
    "nl": "Goedgekeurd (binnen beleid)",
    "fr": "Validé (conforme aux règles)"
  },
  "VENICE ENGINE": {
    "id": "MESIN VENICE",
    "nl": "VENICE-ENGINE",
    "fr": "MOTEUR VENICE"
  },
  "Live Zero-Log LLM": {
    "id": "Model aktif tanpa pencatatan",
    "nl": "Actief taalmodel zonder logopslag",
    "fr": "Modèle actif sans journalisation"
  },
  "Pre-Filter Ready": {
    "id": "Filter awal siap",
    "nl": "Voorfilter gereed",
    "fr": "Préfiltre prêt"
  },
  "Block Payload": {
    "id": "Blokir permintaan",
    "nl": "Verzoek blokkeren",
    "fr": "Bloquer la demande"
  },
  "Reject": {
    "id": "Tolak",
    "nl": "Weigeren",
    "fr": "Refuser"
  },
  "Locked by PDA": {
    "id": "Dikunci oleh PDA",
    "nl": "Vergrendeld door PDA",
    "fr": "Verrouillé par le PDA"
  },
  "Simulate Override": {
    "id": "Simulasikan pengecualian",
    "nl": "Uitzondering simuleren",
    "fr": "Simuler une dérogation"
  },
  "Approve Payload": {
    "id": "Setujui permintaan",
    "nl": "Verzoek goedkeuren",
    "fr": "Approuver la demande"
  },
  "PAYLOAD INTERCEPTED & BLOCKED": {
    "id": "PERMINTAAN DICEGAT DAN DIBLOKIR",
    "nl": "VERZOEK ONDERSCHEPT EN GEBLOKKEERD",
    "fr": "DEMANDE INTERCEPTÉE ET BLOQUÉE"
  },
  "SPL DELEGATE REVOKED (TAG 5)": {
    "id": "IZIN DELEGASI SPL DICABUT (TAG 5)",
    "nl": "SPL-DELEGATIE INGETROKKEN (TAG 5)",
    "fr": "DÉLÉGATION SPL RÉVOQUÉE (TAG 5)"
  },
  "SANDBOX DECISION LOGGED": {
    "id": "KEPUTUSAN SIMULASI TERCATAT",
    "nl": "SIMULATIEBESLUIT VASTGELEGD",
    "fr": "DÉCISION DE SIMULATION ENREGISTRÉE"
  },
  "Build SPL Token Delegate Revoke Tx (Tag 5)": {
    "id": "Siapkan transaksi pencabutan delegasi token SPL (Tag 5)",
    "nl": "Transactie voor intrekking van SPL-tokendelegatie opstellen (tag 5)",
    "fr": "Préparer la révocation de délégation du jeton SPL (tag 5)"
  },
  "accounts ·": {
    "id": "akun ·",
    "nl": "accounts ·",
    "fr": "comptes ·"
  },
  "Token Audit Risk Score": {
    "id": "Skor risiko token",
    "nl": "Risicoscore van de tokencontrole",
    "fr": "Score de risque du jeton"
  },
  "Scanning...": {
    "id": "Memeriksa…",
    "nl": "Bezig met controleren…",
    "fr": "Vérification…"
  },
  "Standby": {
    "id": "Menunggu",
    "nl": "In afwachting",
    "fr": "En attente"
  },
  "High Rug Risk": {
    "id": "Risiko penarikan dana proyek tinggi",
    "nl": "Hoog risico op een rug pull",
    "fr": "Risque élevé de rug pull"
  },
  "DYOR Caution": {
    "id": "Perlu riset lebih lanjut",
    "nl": "Nader onderzoek nodig",
    "fr": "Vérifications supplémentaires conseillées"
  },
  "Verified Safe": {
    "id": "Pemeriksaan keamanan lulus",
    "nl": "Veiligheidscontroles doorstaan",
    "fr": "Contrôles de sécurité réussis"
  },
  "Mint & Freeze Authority Revocation Check": {
    "id": "Periksa pencabutan wewenang mencetak dan membekukan token",
    "nl": "Intrekking van mint- en bevriezingsrechten controleren",
    "fr": "Vérifier la révocation des droits d’émission et de gel"
  },
  "Token-2022 PermanentDelegate & Transfer Hooks": {
    "id": "Delegasi permanen dan kait transfer Token-2022",
    "nl": "Permanente delegatie en transferhooks van Token-2022",
    "fr": "Délégation permanente et hooks de transfert de Token-2022"
  },
  "Top 5 / Top 10 Holder Concentration Analysis": {
    "id": "Konsentrasi 5 dan 10 pemegang terbesar",
    "nl": "Concentratie bij de 5 en 10 grootste houders",
    "fr": "Concentration chez les 5 et 10 principaux détenteurs"
  },
  "READY": {
    "id": "SIAP",
    "nl": "GEREED",
    "fr": "PRÊT"
  },
  "Mint Authority": {
    "id": "Wewenang mencetak token",
    "nl": "Uitgiftebevoegdheid",
    "fr": "Autorité d’émission"
  },
  "Revoked (Fixed Supply)": {
    "id": "Dicabut (pasokan tetap)",
    "nl": "Ingetrokken (vaste voorraad)",
    "fr": "Révoquée (offre fixe)"
  },
  "Freeze Authority": {
    "id": "Wewenang membekukan token",
    "nl": "Bevriezingsbevoegdheid",
    "fr": "Autorité de gel"
  },
  "Revoked (Cannot Blacklist)": {
    "id": "Dicabut (tidak dapat memblokir akun)",
    "nl": "Ingetrokken (kan geen accounts blokkeren)",
    "fr": "Révoquée (blocage des comptes impossible)"
  },
  "Token-2022 Extensions": {
    "id": "Ekstensi Token-2022",
    "nl": "Token-2022-extensies",
    "fr": "Extensions Token-2022"
  },
  "Clean Standard SPL": {
    "id": "SPL standar tanpa ekstensi",
    "nl": "Standaard-SPL zonder extensies",
    "fr": "SPL standard sans extension"
  },
  "Token-2022 Base Mint": {
    "id": "Mint dasar Token-2022",
    "nl": "Standaardmint van Token-2022",
    "fr": "Mint de base Token-2022"
  },
  "Sampled holder concentration · total supply": {
    "id": "Konsentrasi pemegang dalam sampel · total pasokan",
    "nl": "Concentratie van bemonsterde houders · totale voorraad",
    "fr": "Concentration des détenteurs de l’échantillon · offre totale"
  },
  "Deep BuildCheck AI Audit": {
    "id": "Audit mendalam dengan BuildCheck AI",
    "nl": "Diepgaande AI-controle met BuildCheck",
    "fr": "Audit approfondi avec l’IA de BuildCheck"
  },
  "Compiled Intent & Jupiter Quote": {
    "id": "Permintaan siap dan penawaran Jupiter",
    "nl": "Verwerkt verzoek en Jupiter-prijsopgave",
    "fr": "Demande préparée et cotation Jupiter"
  },
  "Awaiting Natural-Language Intent": {
    "id": "Menunggu instruksi Anda",
    "nl": "Wachten op je instructie",
    "fr": "En attente de votre instruction"
  },
  "QUOTED OUTPUT": {
    "id": "JUMLAH YANG DITAWARKAN",
    "nl": "VERWACHTE OPBRENGST",
    "fr": "MONTANT COTÉ"
  },
  "MAX SLIPPAGE": {
    "id": "BATAS PERUBAHAN HARGA",
    "nl": "MAXIMALE KOERSAFWIJKING",
    "fr": "ÉCART DE PRIX MAXIMAL"
  },
  "PDA POLICY CHECK": {
    "id": "PEMERIKSAAN KEBIJAKAN PDA",
    "nl": "PDA-BELEIDSCONTROLE",
    "fr": "VÉRIFICATION DES RÈGLES DU PDA"
  },
  "BLOCKED (EmergencyLock)": {
    "id": "DIBLOKIR (kunci darurat)",
    "nl": "GEBLOKKEERD (noodvergrendeling)",
    "fr": "BLOQUÉ (verrouillage d’urgence)"
  },
  "BLOCKED BY POLICY": {
    "id": "DIBLOKIR OLEH KEBIJAKAN",
    "nl": "GEBLOKKEERD DOOR BELEID",
    "fr": "BLOQUÉ PAR LES RÈGLES"
  },
  "APPROVED BY PDA": {
    "id": "DISETUJUI OLEH PDA",
    "nl": "GOEDGEKEURD DOOR PDA",
    "fr": "APPROUVÉ PAR LE PDA"
  },
  "Enter any Solana DeFi swap instruction on the left and click Compile Guarded Intent to fetch a live Jupiter v1 quote checked against your on-chain spending limits.": {
    "id": "Masukkan instruksi pertukaran DeFi Solana di sebelah kiri, lalu pilih “Siapkan permintaan pertukaran” untuk mengambil penawaran terkini Jupiter v1 yang diperiksa terhadap batas pengeluaran Anda di blockchain.",
    "nl": "Voer links een Solana DeFi-ruilopdracht in en kies ‘Beveiligde ruil voorbereiden’. De actuele prijsopgave van Jupiter v1 wordt getoetst aan je bestedingslimieten op de blockchain.",
    "fr": "Saisissez à gauche une instruction d’échange DeFi Solana puis choisissez « Préparer l’échange contrôlé » pour obtenir une cotation Jupiter v1 vérifiée par rapport à vos limites de dépense sur la blockchain."
  },
  "WALLET_OWNER": {
    "id": "PEMILIK DOMPET",
    "nl": "WALLETEIGENAAR",
    "fr": "PROPRIÉTAIRE DU PORTEFEUILLE"
  },
  "POLICY_PDA": {
    "id": "PDA KEBIJAKAN",
    "nl": "BELEIDS-PDA",
    "fr": "PDA DES RÈGLES"
  },
  "Checking RPC...": {
    "id": "Memeriksa RPC…",
    "nl": "RPC controleren…",
    "fr": "Vérification du RPC…"
  },
  "PDA_STATE": {
    "id": "STATUS PDA",
    "nl": "PDA-STATUS",
    "fr": "ÉTAT DU PDA"
  },
  "VAULT_PROGRAM": {
    "id": "PROGRAM BRANKAS",
    "nl": "KLUISPROGRAMMA",
    "fr": "PROGRAMME DU COFFRE"
  },
  "Checking...": {
    "id": "Memeriksa…",
    "nl": "Bezig met controleren…",
    "fr": "Vérification…"
  },
  "Sync Policy Guardrails to PDA ↗": {
    "id": "Sinkronkan batas kebijakan ke PDA ↗",
    "nl": "Beleidsgrenzen synchroniseren met PDA ↗",
    "fr": "Synchroniser les limites avec le PDA ↗"
  },
  "Unlock Anchor Policy Vault": {
    "id": "Buka kunci brankas kebijakan Anchor",
    "nl": "Anchor-beleidskluis ontgrendelen",
    "fr": "Déverrouiller le coffre de règles Anchor"
  },
  "Set Devnet Emergency Lock": {
    "id": "Aktifkan kunci darurat Devnet",
    "nl": "Noodvergrendeling op Devnet instellen",
    "fr": "Activer le verrouillage d’urgence sur Devnet"
  },
  "SolShield — Venice AI Guarded Swap": {
    "id": "SolShield — Pertukaran dengan pemeriksaan Venice AI",
    "nl": "SolShield — Ruil met controle door Venice AI",
    "fr": "SolShield — Échange contrôlé par Venice AI"
  },
  "sol-shield.xyz · Zero-Log Action": {
    "id": "sol-shield.xyz · Tindakan tanpa pencatatan",
    "nl": "sol-shield.xyz · Actie zonder logopslag",
    "fr": "sol-shield.xyz · Action sans journalisation"
  },
  "Every click on this Blink audits the Jupiter swap route, balance deltas, and token authorities before delivering the unsigned transaction to the user's wallet.": {
    "id": "Saat Blink ini diklik, rute pertukaran Jupiter, perubahan saldo, dan wewenang token diperiksa sebelum transaksi yang belum ditandatangani dikirim ke dompet pengguna.",
    "nl": "Bij elke klik op deze Blink worden de Jupiter-ruilroute, saldowijzigingen en tokenbevoegdheden gecontroleerd voordat de niet-ondertekende transactie naar je wallet gaat.",
    "fr": "Chaque clic sur ce Blink vérifie l’itinéraire de l’échange Jupiter, les variations de solde et les autorisations du jeton avant d’envoyer la transaction non signée au portefeuille."
  },
  "SolShield runs out-of-the-box with our built-in zero-retention engine. Optionally supply your own api.venice.ai key (llama-3.3-70b):": {
    "id": "SolShield dapat langsung digunakan dengan mesin bawaan tanpa retensi data. Jika mau, masukkan kunci api.venice.ai sendiri (llama-3.3-70b).",
    "nl": "SolShield werkt direct met de ingebouwde engine zonder gegevensretentie. Je kunt desgewenst je eigen sleutel voor api.venice.ai invoeren (llama-3.3-70b).",
    "fr": "SolShield fonctionne immédiatement grâce au moteur intégré sans conservation des données. Vous pouvez aussi saisir votre propre clé api.venice.ai (llama-3.3-70b)."
  },
  "Unable to decode transaction or inspect Solana Blink URL.": {
    "id": "Transaksi atau tautan Solana Blink tidak dapat diperiksa.",
    "nl": "De transactie of Solana Blink-URL kan niet worden onderzocht.",
    "fr": "Impossible de décoder la transaction ou d’examiner l’URL du Blink Solana."
  },
  "SolShield Firewall request failed or timed out. Please check input and retry.": {
    "id": "Permintaan ke SolShield Firewall gagal atau waktunya habis. Periksa masukan dan coba lagi.",
    "nl": "Het verzoek aan SolShield Firewall is mislukt of verlopen. Controleer je invoer en probeer opnieuw.",
    "fr": "La demande à SolShield Firewall a échoué ou a expiré. Vérifiez votre saisie et réessayez."
  },
  "Unable to inspect that Solana Token Mint address.": {
    "id": "Alamat mint token Solana ini tidak dapat diperiksa.",
    "nl": "Dit Solana-mintadres kan niet worden gecontroleerd.",
    "fr": "Impossible de vérifier cette adresse de mint Solana."
  },
  "Solana Mainnet RPC request timed out. Please retry in a moment.": {
    "id": "Permintaan RPC ke Solana Mainnet kehabisan waktu. Coba lagi sebentar.",
    "nl": "De RPC-aanvraag aan Solana Mainnet is verlopen. Probeer het zo opnieuw.",
    "fr": "La requête RPC vers Solana Mainnet a expiré. Réessayez dans un instant."
  },
  "Invalid Solana Owner address or failed to build Anchor Policy instruction.": {
    "id": "Alamat pemilik Solana tidak valid atau instruksi kebijakan Anchor gagal dibuat.",
    "nl": "Het Solana-eigenaarsadres is ongeldig of de Anchor-beleidsinstructie kon niet worden gemaakt.",
    "fr": "L’adresse du propriétaire Solana est invalide ou l’instruction de règles Anchor n’a pas pu être créée."
  },
  "Unable to derive Associated Token Account for revoke transaction.": {
    "id": "Akun token terkait untuk transaksi pencabutan tidak dapat ditentukan.",
    "nl": "De gekoppelde tokenrekening voor de intrekking kon niet worden afgeleid.",
    "fr": "Impossible de calculer le compte de jetons associé pour la révocation."
  },
  "https://... or solana-action:https://...": {
    "id": "https://... atau solana-action:https://...",
    "nl": "https://... of solana-action:https://...",
    "fr": "https://... ou solana-action:https://..."
  },
  "Check your wallet is on Devnet to synchronize the beta PDA.": {
    "id": "Pastikan dompet menggunakan Devnet untuk menyinkronkan PDA beta.",
    "nl": "Controleer of je wallet op Devnet staat om de bèta-PDA te synchroniseren.",
    "fr": "Vérifiez que votre portefeuille utilise Devnet pour synchroniser le PDA bêta."
  },
  "Transaction submitted": {
    "id": "Transaksi dikirim",
    "nl": "Transactie ingediend",
    "fr": "Transaction envoyée"
  },
  "Unavailable": {
    "id": "Tidak tersedia",
    "nl": "Niet beschikbaar",
    "fr": "Indisponible"
  },
  "Active": {
    "id": "Aktif",
    "nl": "Actief",
    "fr": "Actif"
  },
  "Ready": {
    "id": "Siap",
    "nl": "Gereed",
    "fr": "Prêt"
  },
  "Risk score": {
    "id": "Skor risiko",
    "nl": "Risicoscore",
    "fr": "Score de risque"
  },
  "above the SOL cap": {
    "id": "melebihi batas SOL",
    "nl": "boven de SOL-limiet",
    "fr": "au-dessus du plafond en SOL"
  },
  "SWAP": {
    "id": "TUKAR",
    "nl": "RUIL",
    "fr": "ÉCHANGE"
  },
  "TRANSFER": {
    "id": "KIRIM",
    "nl": "OVERDRACHT",
    "fr": "TRANSFERT"
  },
  "AUDIT_ONLY": {
    "id": "HANYA PERIKSA",
    "nl": "ALLEEN CONTROLEREN",
    "fr": "VÉRIFICATION SEULE"
  },
  "Inspect wallet {0} on Solana Mainnet and verify its owner program, transaction status and safety.": {
    "id": "Periksa dompet {0} di Solana Mainnet beserta program pemilik, status transaksi, dan keamanannya.",
    "nl": "Onderzoek wallet {0} op Solana Mainnet en controleer het eigenaarsprogramma, de transactiestatus en de veiligheid.",
    "fr": "Examinez le portefeuille {0} sur Solana Mainnet et vérifiez son programme propriétaire, l’état des transactions et sa sécurité."
  },
  "All instructions invoke verified Solana programs within normal parameters. No unauthorized authority changes or malicious Token-2022 hooks detected.": {
    "id": "Semua instruksi memanggil program Solana terverifikasi dengan parameter normal. Pemeriksaan tidak mendeteksi perubahan wewenang tanpa izin atau hook Token-2022 berbahaya.",
    "nl": "Alle instructies roepen geverifieerde Solana-programma’s aan binnen normale parameters. Er zijn geen ongeoorloofde bevoegdheidswijzigingen of schadelijke Token-2022-hooks gedetecteerd.",
    "fr": "Toutes les instructions appellent des programmes Solana vérifiés avec des paramètres normaux. Aucun changement d’autorité non autorisé ni hook Token-2022 malveillant n’a été détecté."
  },
  "CRITICAL WALLET DRAINER DETECTED: This transaction uses SPL SetAuthority to permanently transfer ownership of your token account to an attacker and drains native SOL.": {
    "id": "Penguras dompet kritis terdeteksi. Transaksi menggunakan SPL SetAuthority untuk memindahkan kepemilikan akun token Anda secara permanen ke penyerang dan menguras SOL asli.",
    "nl": "Kritieke walletdrainer gedetecteerd. Deze transactie gebruikt SPL SetAuthority om je tokenrekening permanent over te dragen aan een aanvaller en haalt native SOL weg.",
    "fr": "Menace critique de vidage du portefeuille. Cette transaction utilise SPL SetAuthority pour transférer définitivement le contrôle de votre compte de jetons à un attaquant et vider le solde en SOL natif."
  },
  "CRITICAL TOKEN-2022 HONEYPOT RISK: This token uses an unverified TransferHook CPI program and enables PermanentDelegate clawback authority.": {
    "id": "Risiko jebakan Token-2022 kritis. Token ini menggunakan program CPI TransferHook yang belum terverifikasi dan mengaktifkan wewenang penarikan kembali melalui PermanentDelegate.",
    "nl": "Kritiek honeypotrisico bij Token-2022. Deze token gebruikt een ongeverifieerd TransferHook-CPI-programma en verleent PermanentDelegate de bevoegdheid tokens terug te nemen.",
    "fr": "Risque critique de piège Token-2022. Ce jeton utilise un programme CPI TransferHook non vérifié et autorise la reprise des jetons par PermanentDelegate."
  },
  "HIGH RISK DELEGATE APPROVAL: This transaction grants persistent token spending allowance (ApproveChecked) to an external address.": {
    "id": "Persetujuan delegasi berisiko tinggi. Transaksi ini memberi alamat eksternal izin belanja token yang tetap berlaku melalui ApproveChecked.",
    "nl": "Delegatiegoedkeuring met hoog risico. Deze transactie geeft een extern adres via ApproveChecked een blijvend bestedingsrecht voor tokens.",
    "fr": "Approbation de délégation à haut risque. La transaction accorde à une adresse externe une autorisation persistante de dépenser les jetons via ApproveChecked."
  },
  "Caution advised: This transaction interacts with unverified external instructions or transfers significant native SOL.": {
    "id": "Perlu kewaspadaan. Transaksi ini berinteraksi dengan instruksi eksternal yang belum terverifikasi atau mentransfer SOL asli dalam jumlah besar.",
    "nl": "Voorzichtigheid geboden. Deze transactie gebruikt ongeverifieerde externe instructies of maakt een aanzienlijke hoeveelheid native SOL over.",
    "fr": "Prudence. Cette transaction fait appel à des instructions externes non vérifiées ou transfère une quantité importante de SOL natif."
  },
  "Clean mint telemetry: both Mint Authority and Freeze Authority are revoked, with no malicious Token-2022 clawback extensions detected.": {
    "id": "Wewenang mencetak dan membekukan token sudah dicabut. Tidak terdeteksi ekstensi Token-2022 berbahaya yang dapat menarik kembali token.",
    "nl": "Zowel de uitgifte- als de bevriezingsbevoegdheid is ingetrokken. Er zijn geen schadelijke Token-2022-extensies voor terugvordering gedetecteerd.",
    "fr": "Les autorités d’émission et de gel ont été révoquées. Aucune extension Token-2022 malveillante permettant de reprendre les jetons n’a été détectée."
  }
} satisfies Record<string, Record<Exclude<SiteLanguage, "en">, string>>;

export type StudioMessage = keyof typeof studioCopy;

// Match only complete messages authored by the scanner. Replace slots with the
// captured values so domain names, wallet addresses and quantities survive a switch.
const patterns = (Object.keys(studioCopy) as StudioMessage[])
  .filter(key => key.includes("{0}"))
  .map(key => {
    const pieces = key.split(/\{\d+\}/);
    const escaped = pieces.map(s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    return { key, prefix: pieces[0], regex: new RegExp("^" + escaped.join("(.+?)") + "$", "u") };
  });

export function studioEvidence(text: string, lang: SiteLanguage, depth = 0): string | undefined {
  if (hasStudioMessage(text)) return studioText(lang, text);
  if (depth > 1 || text.length > 2400) return undefined;
  for (const { key, prefix, regex } of patterns) {
    if (!text.startsWith(prefix)) continue;
    const match = regex.exec(text);
    if (match) {
      const values = match.slice(1).map((value, index) => {
        if (key.startsWith("HIGH RUG /")) return value.split(" & ").map(part => studioEvidence(part, lang, depth + 1) ?? part).join(" · ");
        if (key.startsWith("Moderate caution:") || (key.startsWith("Verified canonical") && index === 3)) {
          return studioEvidence(value, lang, depth + 1) ?? value;
        }
        return value;
      });
      return studioText(lang, key, ...values);
    }
  }
  return undefined;
}

export function hasStudioMessage(value: string): value is StudioMessage {
  return Object.hasOwn(studioCopy, value);
}

export function studioText(lang: SiteLanguage, message: StudioMessage, ...values: string[]) {
  const text = lang === "en" ? message : studioCopy[message][lang];
  return values.length ? text.replace(/\{(\d+)\}/g, (key, i) => values[Number(i)] ?? key) : text;
}

