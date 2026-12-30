# Jalankan sendiri
SolShield open source dengan lisensi MIT. Semua yang ada di situs ini berasal dari satu repositori.

[Buka repositorinya di GitHub](https://github.com/Blanksite/solshield)

## Jalankan di komputermu
Kamu butuh Node.js 22.13 atau lebih baru.

```bash
git clone https://github.com/Blanksite/solshield.git
cd solshield
npm ci
cp .env.example .env.local
npm run dev
```

Lalu buka `http://localhost:3000`. Kebanyakan pengecekan jalan tanpa kunci. Tambahkan `VENICE_API_KEY` milikmu ke `.env.local` untuk penjelasan dari AI.

> [!warning] Jangan taruh kunci di dalam kode
> Jangan pernah meng-commit `.env.local`, dan jangan pernah menaruh kunci pribadi wallet di sana.

## Perintah yang berguna
| Perintah | Gunanya |
| --- | --- |
| `npm test` | Menjalankan semua tes |
| `npm run build` | Membangun situsnya |
| `npm run ext:build` | Membangun Browser Guard |

## Di mana mencarinya
| Folder | Isinya |
| --- | --- |
| `src/app` | Halaman dan rute API |
| `src/lib` | Aturan di balik setiap pengecekan |
| `extension` | Browser Guard |
| `mcp-server` | Server MCP |
| `src/content/docs` | Panduan ini |

## Bantu kami
Menemukan kesalahan? [Buat issue](https://github.com/Blanksite/solshield/issues) dengan alamat atau link yang kamu cek dan hasil yang kamu harapkan. Kalau kamu menemukan celah keamanan, kirim pesan ke [@usesolshield](https://x.com/usesolshield) dulu, supaya bisa kami perbaiki sebelum orang lain membacanya.
