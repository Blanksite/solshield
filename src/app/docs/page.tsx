import { GuideText, ToolText } from "@/components/ToolText";
import type { Metadata } from "next";
import Link from "next/link";
import ResearchGuide, { type GuideSection } from "@/components/ResearchGuide";

const description = "Use SolShield to check a project, preview an airdrop claim, trace a wallet transfer, or inspect a Privacy Rings payment.";
export const metadata: Metadata = {
  title: "SolShield Docs | A guide to the research tools",
  description,
  alternates: { canonical: "/docs" },
  openGraph: { title: "SolShield Docs", description, url: "/docs" },
  twitter: { card: "summary", title: "SolShield Docs", description },
};

const sections: GuideSection[] = [
  {
    id: "buildcheck", title: <ToolText text={"Check a project"} />,
    body: <>
      <p><GuideText
        id={"Tempel alamat kontrak token, situs proyek, repositori GitHub, atau postingan X publik ke BuildCheck. Jika memulai dari tautan, cocokkan kontrak dan jaringan hasil pencarian dengan proyek yang ingin diperiksa."}
        nl={"Plak het contractadres van een token, de projectwebsite, een GitHub-repository of een openbaar X-bericht in BuildCheck. Begin je met een link, controleer dan of het gevonden contract en netwerk bij het bedoelde project horen."}
        fr={"Collez dans BuildCheck l’adresse du contrat d’un jeton, le site du projet, un dépôt GitHub ou une publication publique sur X. Si vous partez d’un lien, vérifiez que le contrat et le réseau trouvés correspondent au projet recherché."}
      >Paste a token contract address, project website, GitHub repository, or public X post into BuildCheck. When starting with a link, check that the contract and network SolShield found match the project you meant to investigate.</GuideText></p>
      <p><GuideText
        id={"Buka Claims vs Receipts lalu pilih klaim yang ingin diperiksa. Untuk staking, buka transaksi yang ditautkan dan cocokkan program serta slotnya. Jika laporan hanya menemukan aktivitas jual beli, klaim staking masih belum terverifikasi."}
        nl={"Open Claims vs Receipts en kies een claim die je wilt controleren. Open bij staking de gekoppelde transactie en vergelijk het programma en het slot. Vond het rapport alleen handelsactiviteit, dan blijft de stakingclaim onbevestigd."}
        fr={"Ouvrez Claims vs Receipts et sélectionnez une affirmation à vérifier. Pour le staking, ouvrez la transaction liée et vérifiez le programme et le slot. Si le rapport ne trouve que des échanges, le staking reste à vérifier."}
      >Open <strong>Claims vs Receipts</strong> and pick a claim that matters to you. For a staking product, open the linked transaction and match the program and slot. If the report found only trading activity, the staking claim is still open.</GuideText></p>
      <p><GuideText
        id={"Di X, sebut @SolShieldScan atau @usesolshield dengan kata scan dan alamat kontrak. Tautan pada kartu membuka laporan lengkap."}
        nl={"Noem op X @SolShieldScan of @usesolshield met het woord scan en het contractadres. Via de link bij de kaart open je het volledige rapport."}
        fr={"Sur X, mentionnez @SolShieldScan ou @usesolshield avec le mot scan et l’adresse du contrat. Le lien joint à la carte ouvre le rapport complet."}
      >On X, mention <strong>@SolShieldScan</strong> or <strong>@usesolshield</strong> with <strong>scan</strong> and the contract address. The link accompanying the card opens the full report.</GuideText></p>
      <p><Link href="/buildcheck"><ToolText text={"Open BuildCheck →"} /></Link></p>
    </>,
  },
  {
    id: "airdrop", title: <ToolText text={"Review an airdrop before signing"} />,
    body: <>
      <p><GuideText
        id={"Tempel URL klaim di kolom tautan klaim. Jika hasilnya hanya pemeriksaan domain, situs sudah diperiksa tetapi dampak transaksinya belum diketahui. Jika Anda memiliki transaksi yang belum ditandatangani, pilih data transaksi dan jaringannya."}
        nl={"Plak de claim-URL onder Claimlink. Is alleen het domein gecontroleerd, dan is de site onderzocht maar is het effect van de transactie nog onbekend. Heb je de niet-ondertekende transactie, kies dan Transactiegegevens en selecteer het netwerk."}
        fr={"Collez l’URL dans le champ du lien de réclamation. Si seul le domaine a été vérifié, les effets de la transaction restent inconnus. Si vous disposez des données non signées, choisissez Données de transaction, puis le réseau."}
      >Paste the claim URL into <strong><ToolText text={"Claim link"} /></strong>. If the result says <strong>Domain check only</strong>, the site has been inspected and the transaction effects are still unknown. If you have the unsigned payload, select <strong><ToolText text={"Transaction data"} /></strong> and choose its network.</GuideText></p>
      <p><GuideText
        id={"Periksa aset, penerima, dan setiap izin yang diberikan. Persetujuan token bisa mengizinkan pihak lain memindahkan dana di kemudian hari, meski pratinjau tidak menunjukkan transfer langsung. Pemeriksaan dapat dijalankan tanpa menghubungkan wallet."}
        nl={"Controleer het activum, de ontvanger en de verleende rechten. Een tokenmachtiging kan een ander later geld laten verplaatsen, ook als het voorbeeld geen directe transfer toont. Je kunt de controle zonder walletverbinding uitvoeren."}
        fr={"Vérifiez l’actif, le destinataire et chaque autorisation accordée. Une autorisation sur un jeton peut permettre à un tiers de déplacer des fonds plus tard, même si aucun transfert immédiat n’apparaît. Aucune connexion de portefeuille n’est requise."}
      >Look for the asset, recipient, and any permission the transaction grants. A token approval can let a spender move funds later, even when the preview shows no immediate transfer. You can run the check without connecting a wallet.</GuideText></p>
      <p><Link href="/airdrop"><ToolText text={"Open Airdrop Check →"} /></Link></p>
    </>,
  },
  {
    id: "incident", title: <ToolText text={"Trace a wallet transfer"} />,
    body: <>
      <p><GuideText
        id={"Jika ada, mulai dari hash transaksi atau tanda tangan Solana. Anda juga dapat memasukkan alamat wallet publik atau postingan X tentang insiden. Untuk postingan, tinjau alamat yang ditemukan dan pilih jaringan yang relevan sebelum menelusuri transfer."}
        nl={"Begin met een transactiehash of Solana-handtekening als je die hebt. Je kunt ook een openbaar walletadres of een X-bericht over het incident invoeren. Controleer bij een bericht eerst de gevonden adressen en selecteer het juiste netwerk."}
        fr={"Commencez par le hash de la transaction ou la signature Solana si vous l’avez. Vous pouvez aussi saisir une adresse publique ou une publication X sur l’incident. Pour une publication, vérifiez les adresses extraites et choisissez le réseau avant de suivre les transferts."}
      >Start with a transaction hash or Solana signature if you have it. You can also enter a public wallet address or an X post about the incident. With a post, review the extracted addresses and select the relevant network before following the transfers.</GuideText></p>
      <p><GuideText
        id={"Ikuti perpindahan aset dari pengirim ke penerima pada diagram. Buka bukti transaksi dan cocokkan kontrak serta jumlah token. Jika riwayat sebelum dan sesudah tersedia, periksa transaksi di sekitarnya untuk mencari persetujuan, transfer, atau aktivitas lain."}
        nl={"Volg het activum op de stroomkaart van afzender naar ontvanger. Open het transactiebewijs en vergelijk tokencontract en bedrag. Is de geschiedenis vóór en na de transactie beschikbaar, kijk dan naar machtigingen, transfers en andere walletactiviteit rondom dat moment."}
        fr={"Suivez l’actif de l’expéditeur au destinataire sur le graphique. Ouvrez le reçu et comparez le contrat du jeton et le montant. Si l’historique avant et après est disponible, examinez les autorisations, les transferts et les autres opérations proches."}
      >Use the flow chart to follow an asset from sender to recipient. Open the receipt and match the token contract and amount. Where <strong>Before and after</strong> is available, inspect the surrounding transactions for approvals, transfers, or other wallet activity.</GuideText></p>
      <p><Link href="/wallet-incident"><ToolText text={"Open Wallet Incident Check →"} /></Link></p>
    </>,
  },
  {
    id: "rings", title: <ToolText text={"Inspect a Rings payment"} />,
    body: <>
      <p><GuideText
        id={"Untuk pembayaran Helius Privacy Rings di Solana, lihat informasi yang akan diungkap oleh operasi tersebut atau tempel tanda tangan transaksi final untuk memeriksa bukti publiknya. Baca hasil tiap operasi. Penarikan publik dapat memperlihatkan jumlah pembayaran meskipun langkah sebelumnya memakai transfer privat."}
        nl={"Bekijk voor een Helius Privacy Rings-betaling op Solana welke gegevens de geplande handeling zichtbaar maakt, of plak de definitieve transactiehandtekening om het openbare bewijs te lezen. Beoordeel iedere handeling afzonderlijk. Bij een openbare opname kan het bedrag zichtbaar zijn, ook na een privétransfer."}
        fr={"Pour un paiement Helius Privacy Rings sur Solana, prévisualisez les informations révélées par l’opération prévue ou collez sa signature finalisée pour consulter le reçu. Lisez le résultat de chaque opération. Un retrait public peut révéler un montant même après un transfert privé."}
      >For a Helius Privacy Rings payment on Solana, preview what the planned operation reveals or paste a finalized signature to inspect the public receipt. Read the result for that operation. A public withdrawal can expose an amount even when another step used a private transfer.</GuideText></p>
      <p><Link href="/privacy-check"><ToolText text={"Open Privacy Check →"} /></Link> · <Link href="/privacy-check/watch"><ToolText text={"Watch a public wallet →"} /></Link></p>
    </>,
  },
  {
    id: "agents", title: <ToolText text={"Connect an AI agent"} />,
    body: <>
      <p><GuideText
        id={"Buka halaman MCP, pilih klien Anda, lalu salin pengaturan koneksinya. Coba pemeriksaan hanya-baca pada kontrak atau domain dan baca alasan di hasilnya sebelum agen memutuskan untuk menandatangani."}
        nl={"Open de MCP-pagina, kies je client en kopieer de verbindingsinstellingen. Probeer een controle met leestoegang op een contract of domein en lees de redenen in het antwoord voordat je agent beslist om te tekenen."}
        fr={"Ouvrez la page MCP, choisissez votre client et copiez ses paramètres de connexion. Testez un contrat ou un domaine en lecture seule et examinez les raisons fournies avant que l’agent décide de signer."}
      >Open the MCP page, choose your client, and copy its connection settings. Try a read-only check on a contract or domain and inspect the returned reasons before your agent makes a signing decision.</GuideText></p>
      <p><Link href="/agent-firewall"><ToolText text={"Open MCP setup →"} /></Link></p>
    </>,
  },
];

export default function DocsPage() {
  return <ResearchGuide current="Docs" title={<ToolText text={"Using SolShield"} />} intro={<ToolText text={"Choose a tool for the project claim, unsigned transaction, or settled transfer you want to investigate."} />} sections={sections} />;
}
