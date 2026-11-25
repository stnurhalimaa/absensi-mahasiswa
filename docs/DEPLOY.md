# Panduan Deploy ke Netlify

## Jalur cepat (disarankan)
1. `npm run prod-env` membuat `.netlify-env.local` berisi semua variabel produksi (kunci Google sudah dirapikan satu baris,
   `JWT_SECRET` dibuat baru). File ini rahasia dan diabaikan git. Nilainya tidak ditampilkan di layar.
2. Deploy lewat Netlify CLI (tanpa GitHub), di terminal sendiri:
   ```
   npx netlify login
   npx netlify init            # pilih "Create & configure a new project", nama situs bebas
   npx netlify env:import .netlify-env.local
   npx netlify deploy --prod
   ```
   Alternatif lewat GitHub: push repo, lalu di Netlify pilih **Import an existing project** dan impor variabel dari file tadi
   (Site configuration > Environment variables > Add a variable > Import from a .env file).
3. Hapus `.netlify-env.local` setelah variabel masuk ke Netlify.

## Sebelum deploy
1. Database sudah dimigrasi: `npm run db:migrate` (ke database Supabase yang akan dipakai).
2. Buat admin sungguhan: `npm run create-admin -- emailanda@domain.id "Nama Anda"`. Catat password yang tampil.
3. Setelah admin sungguhan bisa login (cek di lokal), hapus akun demo: `npm run remove-demo -- --yes`.
   Akun demo berpassword `password123` tidak boleh ada di situs publik.
4. Pastikan `.env` tidak ikut di-commit (sudah ada di `.gitignore`).

## Deploy
1. Push repo ke GitHub.
2. Netlify: **Add new site > Import an existing project**, pilih repo. Pengaturan build sudah ada di `netlify.toml`
   (publish `public`, functions `netlify/functions`). Tidak perlu build command.
3. **Site configuration > Environment variables**, isi semua variabel berikut.

| Variabel | Catatan |
|---|---|
| `DATABASE_URL` | Connection string **Transaction pooler** (port 6543) |
| `JWT_SECRET` | String acak panjang. **Berbeda** dari yang dipakai lokal |
| `GOOGLE_SERVICE_ACCOUNT_EMAIL` | `client_email` dari JSON |
| `GOOGLE_PRIVATE_KEY` | `private_key` dari JSON, satu baris, teks `\n` dibiarkan. **Tanpa tanda kutip dan tanpa koma di ujung** |
| `GOOGLE_SPREADSHEET_ID` | ID di URL spreadsheet |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | Opsional; kosong = tanpa notifikasi |
| `SYNC_MAX_ATTEMPTS` | Opsional, default 5 |
| `SESSION_CODE_TTL_MINUTES` | Opsional, default 15 |

4. Deploy ulang setelah mengisi variabel (variabel hanya terbaca pada deploy baru).

## Verifikasi setelah deploy
- [ ] `https://<situs>.netlify.app/api/health` menampilkan `database: ok` dan `google_env: terisi`.
- [ ] Login admin berhasil.
- [ ] Halaman Status Sync: klik **Kirim tes Telegram**, pesan masuk.
- [ ] Buat satu mahasiswa, matkul, enrollment, sesi, lalu absen. Dalam <= 1 menit baris muncul di Spreadsheet
      tanpa menekan apa pun. Ini membuktikan **Scheduled Function** berjalan (lihat juga **Logs > Functions** `sync-scheduled`).
- [ ] QR absen mandiri bisa dipindai dari HP (sekarang alamatnya sudah publik).

## Masalah umum
| Gejala | Penyebab |
|---|---|
| `DECODER routines::unsupported` | `GOOGLE_PRIVATE_KEY` rusak: ada tanda kutip/koma sisa, atau baris terpotong |
| Sync `pending` terus, tidak ada log `sync-scheduled` | Scheduled Function hanya jalan di deploy yang **published** (produksi), bukan deploy preview |
| `The caller does not have permission` | Spreadsheet belum di-share ke email service account sebagai Editor |
| `Requested entity was not found` | `GOOGLE_SPREADSHEET_ID` salah |
| Login selalu 500 | `JWT_SECRET` atau `DATABASE_URL` belum diisi / belum deploy ulang |
| 429 saat login | Pembatasan: 5 gagal dalam 15 menit mengunci kombinasi IP+email selama 15 menit |
