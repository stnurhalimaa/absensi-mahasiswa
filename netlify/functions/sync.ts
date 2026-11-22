import type { Config } from '@netlify/functions';
import { db } from '../../lib/db';
import { requireAuth } from '../../lib/auth';
import { processQueue } from '../../lib/sync';
import { alertEnabled, sendAlert } from '../../lib/alert';
import { handle, json, error, readJson, HttpError } from '../../lib/http';

// Endpoint admin untuk memantau & mengendalikan sinkronisasi:
//   GET  /api/sync/status      ringkasan antrean + daftar job
//   POST /api/sync/run         jalankan worker sekarang
//   POST /api/sync/retry       {id?} ulangi job gagal (semua jika id kosong), lalu langsung jalankan worker
//   POST /api/sync/test-alert  kirim pesan uji Telegram
export default handle(async (req) => {
  requireAuth(req, 'admin');
  const action = new URL(req.url).pathname.split('/').filter(Boolean).pop();

  if (action === 'status' && req.method === 'GET') {
    const counts = await db().query('SELECT status, count(*)::int AS n FROM sync_queue GROUP BY status');
    const jobs = await db().query(
      `SELECT q.id, q.status, q.attempts, q.last_error, q.next_retry_at, q.updated_at, q.alerted,
              c.kode, s.pertemuan_ke, st.nim, a.status AS absen
       FROM sync_queue q
       JOIN attendances a ON a.id = q.attendance_id
       JOIN sessions s ON s.id = a.session_id
       JOIN courses c ON c.id = s.course_id
       JOIN students st ON st.id = a.student_id
       ORDER BY (q.status = 'synced'), q.updated_at DESC
       LIMIT 40`,
    );
    const total = { pending: 0, synced: 0, failed: 0 } as Record<string, number>;
    for (const r of counts.rows) total[r.status] = r.n;
    return json({ total, telegram: alertEnabled(), jobs: jobs.rows });
  }

  if (req.method !== 'POST') return error('Method tidak diizinkan', 405);

  if (action === 'run') return json(await processQueue());

  if (action === 'retry') {
    const b = await readJson<{ id?: number }>(req).catch(() => ({}) as { id?: number });
    const r = await db().query(
      `UPDATE sync_queue SET status = 'pending', attempts = 0, last_error = NULL,
              next_retry_at = now(), alerted = false, updated_at = now()
       WHERE status = 'failed' AND ($1::int IS NULL OR id = $1::int) RETURNING id`,
      [b.id ?? null],
    );
    const summary = await processQueue();
    return json({ diulang: r.rowCount, ...summary });
  }

  if (action === 'test-alert') {
    if (!alertEnabled()) throw new HttpError(400, 'Telegram belum dikonfigurasi (TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID)');
    const ok = await sendAlert('✅ Tes notifikasi Sistem Absensi dari halaman Status Sync.');
    if (!ok) throw new HttpError(502, 'Telegram menolak / tidak dapat dihubungi');
    return json({ ok: true });
  }

  throw new HttpError(404, 'Aksi tidak dikenal');
});

export const config: Config = { path: ['/api/sync/status', '/api/sync/run', '/api/sync/retry', '/api/sync/test-alert'] };
