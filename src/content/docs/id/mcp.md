# Hubungkan agen AI
SolShield punya server MCP. Agen kamu bisa mengecek koin, website atau transaksi sebelum menandatangani apa pun. Server ini hanya bisa membaca. Tidak pernah meminta kunci.

[Buka halaman MCP](/agent-firewall)

## Alamatnya
```text
https://sol-shield.xyz/api/mcp
```

## Claude Code
```bash
claude mcp add --transport http solshield https://sol-shield.xyz/api/mcp
```

## Cursor
Tambahkan ini ke `.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "solshield": { "url": "https://sol-shield.xyz/api/mcp" }
  }
}
```

## Alat-alatnya
| Alat | Yang dijawab |
| --- | --- |
| `solshield_guard_trade` | Apakah agen saya sebaiknya mengizinkan, menanyakan atau memblokir tindakan ini? |
| `solshield_verify_domain` | Apakah website ini dikenal, atau tiruan dari yang dikenal? |
| `solshield_check_token_security` | Siapa yang mengendalikan token ini, dan bisakah dijual? |
| `solshield_audit_wallet_approvals` | Izin mana yang masih aktif di wallet ini? |
| `solshield_check_wallet_activity` | Apa yang dilakukan wallet ini belakangan? |
| `solshield_trace_tx` | Apa yang terjadi di transaksi ini? |
| `solshield_check_eip7702` | Apakah wallet ini menyerahkan kendalinya ke sebuah kontrak? |
| `solshield_sanitize_prompt` | Apakah teks ini mencoba memberi perintah ke agen saya? |
| `solshield_simulate_lean` | Apakah pengecekan kedua atas simulasi Solana ini hasilnya sama? |
| `solshield_verify_lean4_repo` | Apakah pembuktian di repositori ini sudah selesai? |
| `solshield_check_shield_tier` | Tingkat pemegang mana yang dimiliki wallet ini? |

## Tes pertama yang bagus
Minta ke agen kamu: “Pakai SolShield untuk mengecek apakah jup.ag website aslinya.” Agen seharusnya memanggil `solshield_verify_domain` dan kembali dengan jawaban dan alasannya.

## Batas
Satu agen bisa mengirim 20 permintaan per menit. Setelah itu harus menunggu sebentar.

> [!warning] Jawaban bukan izin
> Biarkan agen kamu menganggap blokir sebagai tanda berhenti. Untuk jumlah besar, tetap libatkan manusia.
