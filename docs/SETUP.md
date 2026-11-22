# Panduan Setup (Fase 0)

## 1. Database (Supabase)
1. Buat akun di supabase.com, lalu **New project**.
2. Buka **Project Settings > Database > Connection string**, pilih mode **Transaction pooler** (port 6543).
3. Salin ke `.env` sebagai `DATABASE_URL` (ganti `[YOUR-PASSWORD]`).

## 2. Google Sheets
1. console.cloud.google.com: buat project, aktifkan **Google Sheets API**.
2. **IAM & Admin > Service Accounts**: buat service account, lalu tab **Keys > Add key > JSON**. Simpan file JSON (jangan di-commit).
3. Dari JSON isi `.env`: `client_email` ke `GOOGLE_SERVICE_ACCOUNT_EMAIL`, `private_key` ke `GOOGLE_PRIVATE_KEY`.
4. Buat Spreadsheet kosong di Google Sheets, **Share** ke email service account sebagai **Editor**.
5. ID spreadsheet ada di URL: `docs.google.com/spreadsheets/d/<ID>/edit`, isi ke `GOOGLE_SPREADSHEET_ID`.

## 3. Notifikasi Telegram (opsional)
1. Di Telegram, chat **@BotFather**, kirim `/newbot`, ikuti langkahnya, lalu salin token ke `TELEGRAM_BOT_TOKEN`.
2. Cari bot barumu, tekan **Start**, kirim pesan apa saja.
3. Ambil chat id: buka `https://api.telegram.org/bot<TOKEN>/getUpdates`, cari `"chat":{"id":...}`, lalu isi `TELEGRAM_CHAT_ID`.
   (Jangan bagikan URL itu, karena memuat token.)

## 4. Jalankan lokal
```
cp .env.example .env     # lalu isi nilainya
npm install
npm run db:migrate       # membuat tabel
npm run dev              # buka http://localhost:8888
```
Halaman awal menampilkan hasil `/api/health` (cek koneksi DB).

## 5. Deploy Netlify
1. Push repo ke GitHub, lalu di Netlify **Add new site > Import from Git**.
2. Isi semua variabel `.env` di **Site settings > Environment variables**.
3. Deploy. Buka `https://<site>.netlify.app/api/health`.
