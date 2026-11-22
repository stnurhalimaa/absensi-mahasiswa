import { db } from './db';
import { tabName, upsertRows, type SheetRow } from './sheets';
import { alertEnabled, sendAlert } from './alert';

export interface SyncSummary {
  diproses: number;
  berhasil: number;
  akan_diulang: number;
  gagal_permanen: number;
  error?: string[];
}

export const maxAttempts = () => Number(process.env.SYNC_MAX_ATTEMPTS) || 5;

interface JobData {
  job_id: number;
  waktu: string; // waktu_catat versi teks, untuk mendeteksi perubahan saat job berjalan
  kode: string;
  row: SheetRow;
}

// Memproses antrean sync. Aman dipanggil bersamaan dari beberapa tempat (cron + tombol manual).
export async function processQueue(limit = 100): Promise<SyncSummary> {
  // Klaim job dengan "lease" 2 menit + SKIP LOCKED: worker lain tidak mengambil job yang sama
  const claimed = await db().query(
    `UPDATE sync_queue SET next_retry_at = now() + interval '2 minutes', updated_at = now()
     WHERE id IN (
       SELECT id FROM sync_queue
       WHERE status = 'pending' AND next_retry_at <= now()
       ORDER BY id LIMIT $1 FOR UPDATE SKIP LOCKED)
     RETURNING id`,
    [limit],
  );
  const summary: SyncSummary = { diproses: claimed.rowCount ?? 0, berhasil: 0, akan_diulang: 0, gagal_permanen: 0 };
  if (!summary.diproses) return summary;

  // Baca data TERBARU tiap absensi (bukan snapshot saat job dibuat)
  const { rows } = await db().query(
    `SELECT q.id AS job_id, a.id AS attendance_id, a.waktu_catat::text AS waktu,
            a.status, a.via, s.pertemuan_ke, s.tanggal::text AS tanggal,
            c.kode, st.nim, st.nama
     FROM sync_queue q
     JOIN attendances a ON a.id = q.attendance_id
     JOIN sessions s ON s.id = a.session_id
     JOIN courses c ON c.id = s.course_id
     JOIN students st ON st.id = a.student_id
     WHERE q.id = ANY($1::int[])`,
    [claimed.rows.map((r) => r.id)],
  );

  // Kelompokkan per mata kuliah (= per tab) agar satu batch request per tab
  const groups = new Map<string, JobData[]>();
  for (const r of rows) {
    const job: JobData = {
      job_id: r.job_id,
      waktu: r.waktu,
      kode: r.kode,
      row: [r.attendance_id, r.tanggal, r.pertemuan_ke, r.nim, r.nama, r.status, r.via, r.waktu],
    };
    const key = tabName(r.kode);
    groups.set(key, [...(groups.get(key) ?? []), job]);
  }

  for (const [tab, jobs] of groups) {
    try {
      await upsertRows(tab, jobs.map((j) => j.row));
      for (const j of jobs) await markSynced(j);
      summary.berhasil += jobs.length;
    } catch (e) {
      const msg = (e as Error).message.slice(0, 500);
      (summary.error ??= []).push(`${tab}: ${msg}`);
      for (const j of jobs) {
        const status = await markFailed(j.job_id, msg);
        if (status === 'failed') summary.gagal_permanen++;
        else summary.akan_diulang++;
      }
    }
  }
  await alertFailures();
  return summary;
}

// Kirim SATU ringkasan Telegram untuk semua job gagal yang belum diberitahukan.
// Flag `alerted` ditandai hanya jika pesan benar-benar terkirim, jadi kalau Telegram sedang
// bermasalah, pemberitahuan dicoba lagi di putaran berikutnya (tidak hilang, tidak spam).
async function alertFailures() {
  if (!alertEnabled()) return;
  const { rows } = await db().query(
    `SELECT q.id, q.attempts, q.last_error, c.kode, s.pertemuan_ke, st.nim
     FROM sync_queue q
     JOIN attendances a ON a.id = q.attendance_id
     JOIN sessions s ON s.id = a.session_id
     JOIN courses c ON c.id = s.course_id
     JOIN students st ON st.id = a.student_id
     WHERE q.status = 'failed' AND NOT q.alerted
     ORDER BY q.id LIMIT 20`,
  );
  if (!rows.length) return;
  const baris = rows.slice(0, 10).map((r) => `• ${r.kode} P${r.pertemuan_ke} ${r.nim}`).join('\n');
  const text =
    `⚠️ Sinkronisasi Google Sheets GAGAL (${rows.length} data)\n${baris}\n\n` +
    `Penyebab terakhir: ${String(rows[0].last_error).slice(0, 200)}\n` +
    `Setelah masalah diperbaiki, buka halaman Status Sync lalu klik "Coba lagi".`;
  if (await sendAlert(text)) {
    await db().query('UPDATE sync_queue SET alerted = true WHERE id = ANY($1::int[])', [rows.map((r) => r.id)]);
  }
}

// Tandai synced HANYA jika absensi tidak berubah sejak dibaca. Jika dosen mengubahnya saat
// job berjalan, job tetap pending supaya perubahan terbaru ikut terkirim di putaran berikutnya.
async function markSynced(j: JobData) {
  await db().query(
    `UPDATE sync_queue q SET
       status = CASE WHEN a.waktu_catat::text = $2 THEN 'synced' ELSE 'pending' END,
       next_retry_at = now(), last_error = NULL, updated_at = now()
     FROM attendances a WHERE a.id = q.attendance_id AND q.id = $1`,
    [j.job_id, j.waktu],
  );
}

// Exponential backoff: 5 dtk, 30 dtk, 2 mnt, 10 mnt, 30 mnt. Lewat batas percobaan => failed.
async function markFailed(jobId: number, message: string): Promise<string> {
  const r = await db().query(
    `UPDATE sync_queue SET
       attempts = attempts + 1,
       last_error = $2,
       status = CASE WHEN attempts + 1 >= $3 THEN 'failed' ELSE 'pending' END,
       next_retry_at = now() + make_interval(secs => (ARRAY[5,30,120,600,1800])[LEAST(attempts + 1, 5)]),
       updated_at = now()
     WHERE id = $1 RETURNING status`,
    [jobId, message, maxAttempts()],
  );
  return r.rows[0]?.status ?? 'pending';
}
