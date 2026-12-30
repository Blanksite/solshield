import { GuideText, ToolText } from "@/components/ToolText";
import type { Metadata } from "next";
import Link from "next/link";
import ResearchGuide, { type GuideSection } from "@/components/ResearchGuide";

const description = "How SolShield calculates BuildCheck scores, ranks token holders, and distinguishes a transaction preview from a settled receipt.";
export const metadata: Metadata = {
  title: "SolShield Methodology | Reading the evidence",
  description,
  alternates: { canonical: "/methodology" },
  openGraph: { title: "SolShield Methodology", description, url: "/methodology" },
  twitter: { card: "summary", title: "SolShield Methodology", description },
};

const sections: GuideSection[] = [
  {
    id: "scores", title: <ToolText text={"Build integrity and token risk"} />,
    body: <>
      <p><GuideText
        id={"Integritas produk menilai seberapa kuat bukti mendukung klaim proyek. BuildCheck menghitung rata-rata skor kode, blockchain, domain, dan kepemilikan yang tersedia, lalu menerapkan pengurangan dan batas bukti. Tanpa bukti produk atau jika ada pertentangan penting, skor maksimal 69/100. Risiko kritis pada token atau identitas membatasi skor hingga 41/100."}
        nl={"Productintegriteit geeft aan hoe goed het bewijs de projectclaims onderbouwt. BuildCheck neemt het gemiddelde van de beschikbare scores voor code, blockchain, domein en houders en past daarna aftrekpunten en grenzen op basis van het bewijs toe. Ontbrekend productbewijs of een wezenlijke tegenstrijdigheid begrenst de score op 69/100. Een kritiek token- of identiteitsrisico verlaagt het maximum tot 41/100."}
        fr={"L’intégrité du projet mesure à quel point les preuves étayent ses affirmations. BuildCheck calcule la moyenne des scores disponibles pour le code, la blockchain, le domaine et les détenteurs, puis applique des pénalités et des plafonds liés aux preuves. L’absence de preuve du produit ou une contradiction importante plafonne le score à 69/100. Un risque critique sur le jeton ou l’identité le plafonne à 41/100."}
      ><strong>Build integrity</strong> asks how well the available evidence supports the project’s claims. BuildCheck starts with the average of the available code, chain, domain, and holder scores, then applies penalties and evidence limits. Missing build proof or a material contradiction caps the score at 69/100. A critical token or identity risk caps it at 41/100.</GuideText></p>
      <p><GuideText
        id={"Risiko token menjelaskan apa yang ditemukan saat memeriksa kontrak pada jaringan terpilih. Misalnya, pencabutan kewenangan mint dan freeze menjawab dua pertanyaan khusus tentang token Solana. Bukti untuk perangkat lunak proyek dan distribusi pasokan tetap perlu diperiksa tersendiri."}
        nl={"Tokenrisico beschrijft de bevindingen van de contractcontroles op het geselecteerde netwerk. Ingetrokken mint- en bevriezingsrechten beantwoorden bijvoorbeeld twee specifieke vragen over een Solana-token. De software en de verdeling van het aanbod vergen aparte controles."}
        fr={"Le risque du jeton décrit les résultats des vérifications du contrat sur le réseau choisi. Pour un jeton Solana, la révocation des droits de création et de gel répond à deux questions précises. Le logiciel du projet et la répartition de l’offre demandent des vérifications distinctes."}
      ><strong>Token risk</strong> describes what the contract checks detected on the selected network. For example, revoked mint and freeze authorities answer two specific questions about a Solana token. They leave separate questions about the project’s software and the distribution of its supply.</GuideText></p>
      <aside><p><GuideText
        id={"Skor 69/100 bisa berarti kewenangan token sudah dicabut dan situs berjalan, sementara layanan staking yang diiklankan belum terverifikasi. Buka klaim staking dan cari bukti transaksinya. Skor ini tidak memperkirakan peluang kehilangan dana."}
        nl={"Bij 69/100 kunnen de tokenrechten zijn ingetrokken en de website werken, terwijl de aangekondigde stakingdienst onbevestigd blijft. Open de stakingclaim en zoek het transactiebewijs. De score schat de kans op verlies niet in."}
        fr={"Un score de 69/100 peut correspondre à un jeton aux droits révoqués et à un site fonctionnel avec un service de staking encore non vérifié. Ouvrez l’affirmation sur le staking et cherchez un reçu. Le score n’estime pas la probabilité d’une perte."}
      ><strong>Reading a 69/100.</strong> A token can have revoked authorities and a functioning website while its advertised staking service remains unverified. Open the staking claim and look for a receipt. The score does not estimate the probability of a loss.</GuideText></p></aside>
    </>,
  },
  {
    id: "coverage", title: <ToolText text={"Evidence coverage"} />,
    body: <>
      <p><GuideText
        id={"Cakupan menunjukkan berapa dari empat sumber yang berhasil diamati: kode publik, data penerapan di blockchain, situs saat dijalankan di browser, dan analisis pemegang token. Nilai 2/4 berarti dua sumber teramati. Buka laporan untuk melihat sumber yang dimaksud."}
        nl={"De dekking telt hoeveel van vier bronnen zijn waargenomen: openbare code, implementatie op de blockchain, uitvoering in de browser en houderanalyse. Bij 2/4 zijn twee bronnen waargenomen. Het rapport laat zien welke."}
        fr={"La couverture indique combien de sources sur quatre ont été observées : code public, données de déploiement sur la blockchain, exécution dans le navigateur et analyse des détenteurs. Un résultat de 2/4 signifie que deux sources ont été observées. Le rapport précise lesquelles."}
      >Coverage counts how many of four sources the scan observed. These are public code, on-chain deployment data, browser runtime, and holder analysis. <strong>2/4</strong> means two sources were observed. Open the report to see which two.</GuideText></p>
      <p><GuideText
        id={"HTML only berarti pemindai mengambil isi halaman tetapi tidak melihat aplikasi berjalan. Blocked berarti pemeriksaan akses mencegah peninjauan. Jika Chromium berhasil membuka situs, respons API yang berhasil hanya mendukung perilaku yang diamati dalam sesi tersebut."}
        nl={"HTML only betekent dat de scanner de paginainhoud ophaalde zonder de app te zien draaien. Blocked betekent dat een toegangscontrole het onderzoek verhinderde. Ook als Chromium de site opent, onderbouwt een geslaagde API-aanroep alleen het gedrag in die sessie."}
        fr={"HTML only signifie que le contenu a été récupéré sans observer l’application en fonctionnement. Blocked indique qu’un contrôle d’accès a empêché l’inspection. Même si Chromium ouvre le site, une réponse positive de l’API n’étaye que le comportement observé durant cette session."}
      ><strong>HTML only</strong> means the scanner fetched page content without observing the application run. <strong>Blocked</strong> means an access check prevented inspection. Even when Chromium opens a site, a successful response from a project API supports only the behavior observed in that session.</GuideText></p>
      <p><GuideText
        id={"BuildCheck dapat menggunakan Venice AI untuk menyajikan bukti yang telah dikumpulkan. Gunakan sumber yang ditautkan ke klaim untuk mencocokkan rangkuman dengan pengamatan asli."}
        nl={"BuildCheck kan Venice AI gebruiken om verzameld bewijs te presenteren. Via de bron bij een claim vergelijk je de samenvatting met de oorspronkelijke waarneming."}
        fr={"BuildCheck peut utiliser Venice AI pour présenter les preuves recueillies. La source associée à l’affirmation permet de comparer le résumé à l’observation d’origine."}
      >BuildCheck can use Venice AI to help present collected evidence. The source attached to a claim lets you check what the summary says against the original observation.</GuideText></p>
    </>,
  },
  {
    id: "holders", title: <ToolText text={"Top wallets and excluded vaults"} />,
    body: <>
      <p><GuideText
        id={"Pada Solana, raw top five mengurutkan akun token dalam sampel berdasarkan saldo. Untuk top-five wallets, SolShield menggabungkan akun menurut pemilik yang teridentifikasi dan mengecualikan pool likuiditas, vault staking, serta saldo burn yang dikenali. Semua persentase memakai total pasokan token sebagai penyebut."}
        nl={"Op Solana rangschikt raw top five de geselecteerde tokenaccounts naar saldo. Voor top-five wallets groepeert SolShield accounts per vastgestelde eigenaar en sluit het herkende liquiditeitspools, stakingkluizen en verbrande saldi uit. Alle percentages worden berekend over het totale tokenaanbod."}
        fr={"Sur Solana, raw top five classe les comptes de jetons échantillonnés par solde. Pour top-five wallets, SolShield regroupe les comptes par propriétaire identifié et exclut les pools de liquidité, les coffres de staking et les soldes brûlés reconnus. Le dénominateur est toujours l’offre totale du jeton."}
      >On Solana, <strong>raw top five</strong> ranks token accounts in the sample by balance. For <strong>top-five wallets</strong>, SolShield groups accounts by resolved owner and excludes recognized liquidity pools, staking vaults, and burn balances. Each percentage uses total token supply as its denominator.</GuideText></p>
      <aside><p><GuideText
        id={"Misalnya, lima pemilik wallet dalam sampel memegang 12 juta token dari total 100 juta. Porsinya 12%. Vault likuiditas yang dikenali memegang 30 juta lagi dan ditampilkan terpisah. Mengeluarkan vault dari peringkat tetap menyisakan penyebut 100 juta."}
        nl={"Stel dat vijf walleteigenaren uit de steekproef 12 miljoen tokens bezitten bij een aanbod van 100 miljoen. Hun aandeel is 12%. Een herkende liquiditeitskluis met nog eens 30 miljoen staat apart. Ook zonder die kluis in de ranglijst blijft de noemer 100 miljoen."}
        fr={"Si cinq propriétaires de l’échantillon détiennent 12 millions de jetons sur une offre de 100 millions, leur part est de 12 %. Un coffre de liquidité reconnu détenant 30 millions de plus figure séparément. L’exclure du classement laisse le dénominateur à 100 millions."}
      ><strong>Example.</strong> If five sampled wallet owners hold 12 million tokens out of a 100 million supply, their share is 12%. A recognized liquidity vault holding another 30 million appears separately. Removing it from the ranking leaves the denominator at 100 million.</GuideText></p></aside>
      <p><GuideText
        id={"Untuk membandingkan dari waktu ke waktu, cocokkan kontrak, jaringan, sumber, dan ukuran sampel. Pastikan pemindaian kedua melihat blok atau slot yang lebih baru. Data pemilik yang tidak lengkap bisa membuat hasil tersaring tidak tersedia. Dua wallet pada peringkat yang sama belum tentu dimiliki orang yang sama."}
        nl={"Vergelijk bij tijdreeksen hetzelfde contract, netwerk, dezelfde bron en steekproefgrootte. Controleer of de tweede scan een later blok of slot zag. Bij onvolledige eigenaarsgegevens kan het gefilterde resultaat ontbreken. Twee wallets in één lijst hoeven geen eigenaar te delen."}
        fr={"Pour comparer deux dates, vérifiez le contrat, le réseau, la source et la taille de l’échantillon. La seconde analyse doit avoir observé un bloc ou slot ultérieur. Si les propriétaires sont mal identifiés, le résultat filtré peut manquer. Deux portefeuilles classés ensemble peuvent avoir des propriétaires distincts."}
      >For comparisons over time, match the contract, network, source, and sample size. Check that the second scan observed a later block or slot. Incomplete owner data can leave the filtered result unavailable. Two wallets can appear in the same ranking without sharing an owner.</GuideText></p>
    </>,
  },
  {
    id: "receipts", title: <ToolText text={"Matching a claim to a receipt"} />,
    body: <>
      <p><GuideText
        id={"Buka penjelajah pada jaringan yang disebutkan di laporan. Cocokkan ID transaksi, status eksekusi, program atau kontrak, dan operasinya. Untuk klaim staking Solana, gunakan tanda tangan final dan slot untuk menemukan instruksi. Swap dengan token yang sama hanya membuktikan swap tersebut terjadi."}
        nl={"Open de gekoppelde explorer op het netwerk uit het rapport. Vergelijk transactie-ID, uitvoeringsstatus, programma of contract en de handeling. Gebruik bij Solana-staking de definitieve handtekening en het slot om de instructie te vinden. Een swap met hetzelfde token bewijst alleen die swap."}
        fr={"Ouvrez l’explorateur du réseau indiqué. Comparez l’identifiant, le statut d’exécution, le programme ou contrat et l’opération. Pour du staking Solana, utilisez la signature finalisée et le slot pour retrouver l’instruction. Un échange du même jeton prouve uniquement cet échange."}
      >Open the linked explorer on the network named in the report. Match the transaction identifier, execution status, program or contract, and operation. For a Solana staking claim, use the finalized signature and slot to locate the instruction. A swap involving the same token proves only that the swap took place.</GuideText></p>
      <p><GuideText
        id={"Verified berlaku untuk klaim spesifik yang didukung bukti. Contradicted berarti ada bukti yang bertentangan. Unverified berarti bukti belum menjawab pertanyaannya. Hasil berikutnya dapat berubah seiring perubahan kode, situs, dan keadaan blockchain."}
        nl={"Verified geldt voor de specifieke claim die het aangehaalde bewijs ondersteunt. Contradicted betekent dat er tegenbewijs is. Unverified betekent dat het verzamelde bewijs geen uitsluitsel geeft. Latere scans kunnen andere bevindingen opleveren als code, websites en blockchain veranderen."}
        fr={"Verified s’applique à l’affirmation précise étayée par les preuves citées. Contradicted indique que des preuves contradictoires ont été trouvées. Unverified signifie que les éléments recueillis ne permettent pas de conclure. Une analyse ultérieure peut différer si le code, le site ou l’état de la blockchain évolue."}
      ><strong>Verified</strong> applies to the specific claim supported by the cited evidence. <strong>Contradicted</strong> means the scan found conflicting evidence. <strong><ToolText text={"Unverified"} /></strong> means the collected evidence did not settle the question. A later scan may have different evidence as code, websites, and chain state change.</GuideText></p>
    </>,
  },
  {
    id: "transfers", title: <ToolText text={"Previews and settled transfers"} />,
    body: <>
      <p><GuideText
        id={"Sebelum ditandatangani, data transaksi bisa mengungkap instruksi, penerima, atau izin pengeluaran. Simulasi memakai kondisi jaringan saat dijalankan. Saldo, harga, dan kondisi kontrak dapat berubah sebelum transaksi selesai. URL klaim saja mungkin hanya memberi bukti tentang domain."}
        nl={"Vóór ondertekening kunnen transactiegegevens instructies, ontvangers of uitgaverechten tonen. De simulatie gebruikt de actuele blockchainstatus. Saldi, prijzen en contracten kunnen veranderen voordat de transactie definitief is. Een claim-URL alleen levert soms enkel domeingegevens op."}
        fr={"Avant signature, les données peuvent révéler les instructions, les destinataires ou les droits de dépense. Une simulation utilise l’état du réseau à cet instant. Soldes, prix et contrats peuvent changer avant la confirmation. Un lien de réclamation seul peut uniquement renseigner sur le domaine."}
      >Before signing, an unsigned payload can reveal instructions, recipients, or spending permissions. A simulation uses the chain state available when it runs. Balances, prices, and contract state can change before the transaction settles. A claim URL alone may provide only domain evidence.</GuideText></p>
      <p><GuideText
        id={"Setelah transaksi selesai, bukti transaksi dan peristiwa transfer bisa menunjukkan aset yang berpindah di antara dua alamat. Riwayat sekitar hanyalah sampel. Persetujuan sebelumnya bisa menjadi petunjuk, tetapi waktu saja tidak membuktikan apa yang diklik pemilik, siapa yang mengendalikan alamat, atau bagaimana kunci diakses."}
        nl={"Na bevestiging kunnen transactiebewijzen en transfergebeurtenissen tonen welk activum tussen twee adressen is verplaatst. De omliggende geschiedenis is een steekproef. Een eerdere machtiging kan een aanwijzing zijn, maar de timing alleen bewijst niet waarop iemand klikte, wie een adres beheerde of hoe toegang tot een sleutel is verkregen."}
        fr={"Après confirmation, les reçus et événements de transfert peuvent indiquer quel actif a circulé entre deux adresses. L’historique autour de l’opération reste un échantillon. Une autorisation antérieure peut être une piste, mais la chronologie seule n’établit ni le clic du propriétaire, ni le contrôle d’une adresse, ni l’accès à une clé."}
      >After settlement, transaction receipts and transfer events can show which asset moved between two addresses. The surrounding history is a sample. An earlier approval can be a lead, but timing alone cannot establish what the wallet owner clicked, who controlled an address, or how a key was accessed.</GuideText></p>
      <p><Link href="/docs/wallet-terminal#follow-the-money"><ToolText text={"Follow a transfer in Wallet Incident Check →"} /></Link></p>
    </>,
  },
];

export default function MethodologyPage() {
  return <ResearchGuide current="Methodology" title={<ToolText text={"Reading the evidence"} />} intro={<ToolText text={"Follow a finding from its score to the source, and see which questions the available data can answer."} />} sections={sections} />;
}
