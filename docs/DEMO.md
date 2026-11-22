# Skenario Demo Presentasi

Siapkan tiga jendela: (1) dosen, (2) mahasiswa (incognito), (3) Google Spreadsheet. Satu lagi untuk admin
(halaman Status Sync) dan Telegram di HP.

## A. Alur normal (3 menit)
1. **Dosen:** Sesi & absensi, pilih matkul, **Buat sesi pertemuan baru**, buka absensinya, **Buka kode absen**.
2. **Mahasiswa:** Absen dengan kode (atau scan QR), masukkan kode. Tampil "Berhasil".
3. **Dosen:** muat ulang absensi: mahasiswa itu `Hadir`, via `self`.
4. **Admin:** Status Sync menunjukkan job `pending`, lalu `synced` dalam <= 1 menit (di lokal: klik **Sync sekarang**).
5. **Spreadsheet:** baris baru muncul di tab matkul. Jelaskan: DB langsung terbarui, Sheets menyusul = **eventual consistency**.

## B. Idempotency (1 menit)
1. Dosen mengubah status mahasiswa tadi (misal `Hadir` ke `Izin`), simpan.
2. Sync lagi. Di Spreadsheet **baris yang sama berubah**, tidak ada baris baru. Kuncinya `attendance_id`.

## C. Fault tolerance: Google mati (4 menit)
Tujuan: absensi tetap berjalan saat Sheets tidak bisa dihubungi, lalu pulih sendiri.

1. Di `.env` lokal ubah `GOOGLE_SPREADSHEET_ID` menjadi nilai salah (misal `salah`) dan `SYNC_MAX_ATTEMPTS=1`.
   Restart `npm run dev`.
2. Mahasiswa absen. **Berhasil**, karena aplikasi tidak bergantung pada Sheets saat menyimpan.
3. Admin: Status Sync, klik **Sync sekarang**. Job berubah `failed` dengan pesan error, dan **notifikasi Telegram masuk**.
4. Kembalikan `GOOGLE_SPREADSHEET_ID` yang benar, restart server.
5. Klik **Coba lagi semua yang gagal**. Job `synced`, data muncul di Spreadsheet. **Tidak ada data hilang.**

(Di produksi, backoff sungguhan: 5 dtk, 30 dtk, 2 mnt, 10 mnt, 30 mnt, baru `failed` setelah `SYNC_MAX_ATTEMPTS`.
`SYNC_MAX_ATTEMPTS=1` hanya agar demo tidak menunggu belasan menit.)

## D. Laporan dan dashboard (2 menit)
1. Tutup sesi: mahasiswa yang belum absen otomatis `Alpha`.
2. Laporan: tabel rekap, grafik, **Unduh CSV**.
3. Dashboard admin: rata-rata kehadiran per matkul dan daftar mahasiswa berisiko (<75%).

## E. Keamanan singkat (opsional)
- Login salah 5 kali: akun terkunci 15 menit (429), bahkan dengan password benar.
- Mahasiswa mencoba membuka halaman laporan dosen: ditolak (403).

## Pertanyaan yang mungkin muncul
- **Kenapa tidak langsung tulis ke Sheets?** Google bisa lambat/mati/kena kuota; absensi tidak boleh ikut gagal.
  Dengan outbox, penyimpanan dan pengiriman dipisah.
- **Bagaimana kalau job terkirim dua kali?** Aman: baris Sheets dicari berdasarkan `attendance_id`, jadi di-update, bukan digandakan.
- **Bagaimana kalau dua worker berjalan bersamaan?** Job diklaim dengan lease dan `SKIP LOCKED`, jadi tidak diproses ganda.
- **Kenapa tidak real-time?** Batas Scheduled Function Netlify adalah 1 menit. Ini dijelaskan sebagai eventual consistency.
