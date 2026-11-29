# Sistem Informasi Absensi dengan Sinkronisasi Otomatis ke Google Spreadsheet

Proyek mata kuliah **Sistem Terdistribusi**. Aplikasi web untuk mengelola mahasiswa dan mencatat kehadiran
secara digital, dengan laporan rekap. Setiap absensi yang tersimpan otomatis dikirim ke Google Spreadsheet.

Anggota: Audiawaliya Pratiwi Utami, Amrah, Andi Mutiara Ayu Larasati, Nur Wahyu.

## Ide utama

**PostgreSQL adalah sumber kebenaran; Google Sheets adalah replika** yang disinkronkan secara asinkron.
Absensi tidak pernah gagal hanya karena Google bermasalah.

```
Browser -> Netlify Functions (API) -> PostgreSQL (Supabase)
                                         |  satu transaksi: absensi + job di sync_queue
                          Scheduled Function (tiap menit) -> Google Sheets API -> Spreadsheet
                                         |  gagal berulang
                                      Telegram (notifikasi)
```

Diagram lengkap, alur, dan ERD: [docs/ARSITEKTUR.md](docs/ARSITEKTUR.md).

## Fitur

| Peran | Fitur |
|---|---|
| Admin | Kelola dosen, mahasiswa, mata kuliah, enrollment; dashboard; laporan; pantau & kendalikan sinkronisasi |
| Dosen | Buat sesi pertemuan; input absensi manual; buka **kode/QR** absen mandiri; tutup sesi (yang kosong = Alpha); laporan + CSV |
| Mahasiswa | Absen mandiri dengan kode/QR; riwayat dan rekap kehadiran sendiri |

## Konsep sistem terdistribusi dan lokasinya di kode

| Konsep | Penerapan | Kode |
|---|---|---|
| Outbox pattern | Absensi dan job sync ditulis dalam **satu transaksi** | [lib/attendance.ts](lib/attendance.ts) |
| Eventual consistency | DB terbarui langsung, Sheets menyusul (<= 1 menit) | [lib/sync.ts](lib/sync.ts) |
| Fault tolerance | Sheets mati: absensi tetap tersimpan, job menunggu | [lib/sync.ts](lib/sync.ts) |
| Retry + exponential backoff | 5 dtk, 30 dtk, 2 mnt, 10 mnt, 30 mnt, lalu `failed` | `markFailed` di [lib/sync.ts](lib/sync.ts) |
| Idempotency | Tiap baris Sheets berkunci `attendance_id`: ada = update, tidak ada = tambah | [lib/sheets.ts](lib/sheets.ts) |
| Konkurensi antar worker | Klaim job dengan lease + `FOR UPDATE SKIP LOCKED` | `processQueue` di [lib/sync.ts](lib/sync.ts) |
| Tidak kehilangan perubahan | Job tidak ditandai selesai bila absensi berubah saat job berjalan | `markSynced` di [lib/sync.ts](lib/sync.ts) |
| Batching / rate limiting | Satu batch request per mata kuliah per putaran | [lib/sheets.ts](lib/sheets.ts) |
| Monitoring & alerting | Halaman Status Sync + notifikasi Telegram (sekali per kegagalan) | [lib/alert.ts](lib/alert.ts) |
| Stateless server | Rate limit login disimpan di DB, bukan memori | [netlify/functions/auth-login.ts](netlify/functions/auth-login.ts) |

## Teknologi

Netlify (hosting + Functions + Scheduled Functions), Node.js/TypeScript, PostgreSQL (Supabase),
Google Sheets API (Service Account), Telegram Bot API. Frontend: HTML + CSS + JavaScript murni (tanpa build step).

## Menjalankan lokal

Panduan lengkap: [docs/SETUP.md](docs/SETUP.md).

```
cp .env.example .env     # isi nilainya
npm install
npm run db:migrate       # buat tabel
npm run seed             # akun & data demo (khusus pengembangan)
npm run dev              # http://localhost:8888
```

`npm run seed` membuat akun contoh untuk database pengembangan saja (lihat [scripts/seed.mjs](scripts/seed.mjs)). Jangan dijalankan pada database yang dipakai situs publik.

| Perintah | Fungsi |
|---|---|
| `npm run dev` | Server pengembangan |
| `npm run typecheck` | Cek tipe TypeScript |
| `npm run db:migrate` | Terapkan skema (aman diulang) |
| `npm run seed` | Buat akun/data demo |
| `npm run create-admin -- email "Nama"` | Buat admin sungguhan (password acak) |
| `npm run remove-demo -- --yes` | Hapus akun/data demo sebelum dipakai sungguhan |

Catatan: Scheduled Function (sync tiap menit) hanya aktif di situs yang sudah di-deploy. Saat lokal, gunakan
tombol **Sync sekarang** di halaman Status Sync.

## Mengganti tampilan (UI)

Semua logika ada di backend `/api/*`; halaman hanya memanggil API itu, jadi tampilan bisa diganti tanpa menyentuh backend.

- **Warna, ukuran, mode gelap:** ubah *design tokens* di bagian atas [public/css/app.css](public/css/app.css) (`:root { --accent: ...; }`).
- **Komponen** (tombol, tabel, kartu, badge, tab): kelas CSS di berkas yang sama.
- **Navigasi per peran dan helper** (`api`, `guard`, `toast`, `badge`): [public/js/app.js](public/js/app.js).
- **Isi tiap halaman:** satu berkas HTML per halaman di [public/](public/), logikanya di blok `<script type="module">` di bawahnya.
- Yang perlu dijaga saat mengganti markup: atribut `id` dan `data-*` yang dipakai skrip halaman.

## Deploy dan demo

- Deploy ke Netlify: [docs/DEPLOY.md](docs/DEPLOY.md)
- Skenario demo presentasi: [docs/DEMO.md](docs/DEMO.md)

## Struktur

```
netlify/functions/   endpoint API + fungsi terjadwal (sync-scheduled)
lib/                 db, auth, http, attendance (outbox), sync (worker), sheets, alert, sessionCode
db/schema.sql        skema database
scripts/             migrate, seed, create-admin, remove-demo
public/              halaman HTML; css/app.css (design tokens + komponen), js/app.js (API client, navigasi, toast)
docs/                arsitektur, setup, deploy, demo
```

## Batasan yang diketahui

- Sync berjalan paling cepat sekali per menit (batas Scheduled Function Netlify), bukan real-time.
- Persentase kehadiran = Hadir / pertemuan terhitung. Pertemuan terhitung = sesi yang ditutup atau sudah ada absensi.
  Izin dan Sakit tidak dihitung hadir.
- Kode absen mandiri tidak mengikat lokasi/perangkat; keamanannya bergantung pada masa berlaku kode yang singkat.
- Tab Spreadsheet diberi nama kode mata kuliah, sehingga kode tidak bisa diubah setelah ada data absensi.
- Menghapus mahasiswa atau mata kuliah tidak menghapus baris yang sudah ada di Spreadsheet.
