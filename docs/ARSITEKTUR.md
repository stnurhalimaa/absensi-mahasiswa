# Arsitektur & Desain

Prinsip: **PostgreSQL = sumber kebenaran, Google Sheets = replika** yang disinkronkan secara asinkron (eventual consistency).

## Arsitektur

```mermaid
flowchart LR
  B[Browser<br/>Admin / Dosen / Mahasiswa] -->|HTTPS| F[Frontend statis<br/>Netlify]
  F -->|/api/*| API[Netlify Functions<br/>REST API]
  API --> DB[(PostgreSQL<br/>Supabase/Neon)]
  API -->|simpan absen + catat job<br/>dalam 1 transaksi| Q[(sync_queue<br/>outbox)]
  CRON[Scheduled Function<br/>tiap 1 menit] -->|ambil job pending| Q
  CRON -->|batch append/update| GS[Google Sheets API]
  GS --> SS[[Spreadsheet<br/>1 tab per matkul]]
  CRON -.gagal > N kali.-> TG[Telegram]
```

## Flow absen mandiri

```mermaid
sequenceDiagram
  participant D as Dosen
  participant S as Server
  participant M as Mahasiswa
  D->>S: Buka sesi pertemuan
  S-->>D: Kode 6 karakter + QR (berlaku N menit)
  M->>S: Login lalu kirim kode
  S->>S: Validasi: kode aktif, terdaftar di kelas, belum absen
  S->>S: Transaksi: INSERT attendance + INSERT sync_queue
  S-->>M: Absen tersimpan (Hadir)
  Note over S: Sync ke Sheets berjalan terpisah (async)
```

## Flow sinkronisasi

```mermaid
flowchart TD
  A[Scheduled Function jalan] --> B[Ambil job pending<br/>next_retry_at <= now]
  B --> C{Ada job?}
  C -- tidak --> Z[Selesai]
  C -- ya --> D[Kelompokkan per matkul, kirim batch ke Sheets]
  D --> E{Berhasil?}
  E -- ya --> F[status = synced]
  E -- tidak --> G[attempts++ ; next_retry_at = backoff]
  G --> H{attempts >= MAX?}
  H -- tidak --> Z
  H -- ya --> I[status = failed + kirim webhook alert]
  F --> Z
  I --> Z
```

Idempotency: tiap baris Sheets memuat `attendance_id`. Worker mencari baris dengan ID itu; jika ada di-update, jika tidak di-append. Job terkirim dua kali tidak membuat duplikat.

## ERD

```mermaid
erDiagram
  users ||--o| students : "akun"
  users ||--o{ courses : "dosen mengampu"
  students ||--o{ enrollments : ""
  courses ||--o{ enrollments : ""
  courses ||--o{ sessions : ""
  sessions ||--o{ attendances : ""
  students ||--o{ attendances : ""
  attendances ||--o{ sync_queue : "outbox"
```

Detail kolom: lihat `db/schema.sql`.

## Konsep sistem terdistribusi yang diterapkan

| Konsep | Penerapan |
|---|---|
| Eventual consistency | DB langsung terbarui, Sheets menyusul |
| Fault tolerance | Sheets mati, absensi tetap tersimpan |
| Outbox pattern | Tabel `sync_queue` ditulis satu transaksi dengan absensi |
| Retry + exponential backoff | 5s, 30s, 2m, 10m, ... |
| Idempotency | Kunci `attendance_id` di tiap baris Sheets |
| Batching / rate limiting | Worker mengirim per batch agar tidak kena kuota Google |
| Konkurensi worker | Lease + `FOR UPDATE SKIP LOCKED`; job tidak ditandai selesai bila data berubah saat dikirim |
| Monitoring & alerting | Halaman Status Sync + notifikasi Telegram (sekali per kegagalan) |
| Stateless server | Rate limit login disimpan di tabel `login_attempts` |
