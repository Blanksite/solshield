# Browser Guard
Ekstensi Chrome yang melihat permintaan ke wallet sebelum wallet kamu terbuka.

[Pasang dari Chrome Web Store](https://chromewebstore.google.com/detail/solshield-browser-guard/dkddplibjobnngcgdhiglallpgclfhih)

## Yang terjadi saat sebuah situs meminta sesuatu
1. Sebuah website meminta wallet kamu menandatangani.
2. Browser Guard terbuka lebih dulu dan menunjukkan akibat permintaan itu, di Solana dan di jaringan sejenis Ethereum.
3. Kamu yang memutuskan. Kalau lanjut, wallet kamu sendiri tetap meminta tanda tangan.

![Permintaan yang memberi aplikasi bobol akses ke koinmu.](/docs-art/browser-guard-warning.webp 560x242)

## Yang diperingatkan
- Izin tanpa batas
- Situs yang mirip situs terkenal
- Aplikasi yang ada di daftar bobol kami
- Alamat yang kamu salin tapi ditukar dengan alamat mirip
- Website yang menyuruh kamu menempel perintah di komputer

## Claim Only
Nyalakan **Claim Only** saat kamu membuka halaman untuk klaim. Di tab itu, situsnya bisa melihat alamat kamu, tapi Browser Guard memblokir permintaan yang didukung di jaringan sejenis Ethereum kalau permintaan itu bisa memindahkan koinmu.

## Coba tanpa risiko
[Demo tanda tangan](/demos/browser-guard/index.html) memakai wallet pura-pura, jadi kamu bisa melihat semua peringatannya.

> [!warning] Tidak semuanya bisa terlihat
> Wallet juga bisa menerima permintaan lewat jalur yang tidak dilihat Browser Guard, misalnya lewat HP. Selalu baca apa yang ditampilkan wallet kamu.
