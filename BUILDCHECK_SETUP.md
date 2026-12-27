# SolShield® BuildCheck & `@SolShieldCheck` Setup Checklist

Semua kode Phase 1 (Web App `/buildcheck`) dan Phase 2 (X Bot `@SolShieldCheck` + Remote Chromium CDP Proxy) sudah siap pakai. Di bawah ini **hanya hal-hal yang perlu kamu isi / aktifkan** saat ingin membawa sistem ini online.

---

## 1. Akun & API Key yang Perlu Disiapkan

| Variable | Wajib / Opsional | Keterangan & Cara Dapat |
| --- | --- | --- |
| `VENICE_API_KEY` | Sangat Disarankan | Ambil di [venice.ai/settings/api](https://venice.ai/settings/api). Mengaktifkan **Vision (`qwen3-vl-235b-a22b`)** untuk membaca screenshot UI web asli + **Reasoning (`llama-3.3-70b`)** dengan Zero Data Retention. Tanpa key ini, engine fallback tetap jalan deterministik, atau user web bisa isi key lewat tombol **Venice BYOK**. |
| `SOLANA_RPC_URL` | Disarankan (Prod) | Default memakai public mainnet RPC (`api.mainnet-beta.solana.com` yg sering rate-limit). Gunakan Helius / QuickNode gratis di `.env` agar scan token selalu cepat. |
| `GITHUB_TOKEN` | Opsional | Classic/Fine-grained Personal Access Token (read-only public repos) agar limit GitHub API naik dari 60 req/jam → 5.000 req/jam. |
| `X_BEARER_TOKEN` + `X_API_KEY`, `X_API_SECRET`, `X_ACCESS_TOKEN`, `X_ACCESS_SECRET` | Wajib untuk Phase 2 Bot | Buat akun X **`@SolShieldCheck`** → daftar App di X Developer Portal (tier **Basic** untuk read mentions + reply media) → set permission **Read and Write** → generate Access Token & Secret atas nama `@SolShieldCheck`. |

---

## 2. Tes Cepat Lokal Sebelum Online (Tanpa VPS & Tanpa X API Key)

- **Web App `/buildcheck`:**
  ```bash
  npm run dev
  # lalu buka http://localhost:3000/buildcheck
  ```
- **Test Worker Bot + Generate PNG Evidence Card secara lokal:**
  ```bash
  npm run bot:check -- "https://github.com/Blanksite/solshield"
  # Output PNG tersimpan di worker/out/evidence-*.png dan draft balasan X dicetak di terminal
  ```

---

## 3. Setup VPS (Ubuntu 24.04 — 2 GB RAM, ~$5–$6/bln)

Satu VPS ringan cukup untuk menjalankan **2 service sekaligus** lewat PM2:
1. **`solshield-bot`** — mendengar mention `@SolShieldCheck` 24/7, membuka link di Chromium, audit via Venice AI, dan membalas dengan PNG Evidence Card.
2. **`solshield-cdp`** — menyediakan remote Chromium WebSocket untuk web **`sol-shield.xyz/buildcheck`** di Vercel agar tidak perlu langganan Browserless berbayar.

Langkah di VPS:
```bash
git clone https://github.com/Blanksite/solshield.git
cd solshield
bash worker/setup-vps.sh

cp .env.example .env
nano .env
```

Isi minimal di `.env` VPS:
- `VENICE_API_KEY=...`
- `SOLANA_RPC_URL=...`
- `GITHUB_TOKEN=...`
- `CDP_AUTH_TOKEN=<buat_string_acak_panjang_32_karakter>`
- `X_BEARER_TOKEN=...`, `X_API_KEY=...`, `X_API_SECRET=...`, `X_ACCESS_TOKEN=...`, `X_ACCESS_SECRET=...`
- Uji dulu `BOT_DRY_RUN=true` → kalau log sudah clean, ubah jadi `BOT_DRY_RUN=false` agar bot mulai balas mention live.

Jalankan permanen dengan PM2:
```bash
pm2 start worker/ecosystem.config.cjs
pm2 save
pm2 startup
```

### Update kode di server

```bash
cd solshield
git fetch origin
git reset --hard origin/main
npm ci
pm2 restart solshield-bot solshield-cdp
```

`git reset --hard` menyamakan semua file kode dengan GitHub, jadi editan langsung di server akan hilang. File `.env` tidak ikut berubah. Pakai ini, bukan `git pull`, karena riwayat repo pernah ditulis ulang pada 27 Desember 2026.

### (Opsional) Ekspos `solshield-cdp` via HTTPS (`wss://`) untuk Vercel
Vercel perlu URL `wss://` (HTTPS WebSocket). Tidak harus subdomain baru: satu path di domain yang sudah punya HTTPS cukup.
```caddyfile
leansol.sol-shield.xyz {
    handle /browser {
        reverse_proxy 127.0.0.1:3001
    }
}
```
Lalu di **Vercel Environment Variables** project `solshield`, tambahkan:
- `BUILDCHECK_BROWSER_WS_ENDPOINT=wss://leansol.sol-shield.xyz/browser`
- `BUILDCHECK_BROWSER_AUTH_TOKEN=<isi yang sama dengan CDP_AUTH_TOKEN di VPS>`

Jangan taruh kuncinya di alamat (`?token=...`). Koneksi seperti itu ditolak dan scan kembali ke "HTML only".

Kalau server browser jalan di Docker, pakai `worker/chrome-seccomp.json` sebagai profil seccomp. Itu profil bawaan Docker ditambah tiga izin yang dibutuhkan sandbox Chromium:
```yaml
security_opt: ["no-new-privileges:true", "seccomp=/path/ke/chrome-seccomp.json"]
```
Batasnya bisa diatur lewat `CDP_MAX_SESSIONS` (bawaan 4 koneksi) dan `CDP_SESSION_MS` (bawaan 90 detik).

Pastikan browsernya benar-benar menjawab sebelum deploy. Pakai nilai yang sama dengan di Vercel:
```bash
BUILDCHECK_BROWSER_WS_ENDPOINT="wss://leansol.sol-shield.xyz/browser" BUILDCHECK_BROWSER_AUTH_TOKEN="..." npm run cdp:check
```
Kalau hasilnya "Browser works (remote-cdp)", scan akan memakai browser. Kalau tidak, halaman BuildCheck menampilkan "HTML only".

Terakhir jalankan deploy web ke Vercel saat sudah siap:
```bash
npx vercel --prod
```

## Trying a product live

`POST /api/buildcheck/try` takes a saved `reportId`, opens that report's website in the configured Chromium and streams what the browser sees. The visited address always comes from the report.

- Rules in `src/lib/buildcheck/product-try-rules.ts` decide what may be pressed or typed. Wallets, accounts, payments, downloads, personal fields and live chats are excluded, and the browser stays on the project's own site.
- Venice AI may choose the next button from the list those rules allow. Fixed rules judge every answer.
- A result that proved something is kept with its report for six hours, any other for ten minutes. Runs count toward `BUILDCHECK_DAILY_WORK_LIMIT` and take one browser session for up to 70 seconds.
- `tests/buildcheck-product-try.browser.test.ts` runs the whole visit against small local websites when Chromium is installed.
