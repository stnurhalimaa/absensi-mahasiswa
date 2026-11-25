import type { Config } from '@netlify/functions';
import { db, tx } from '../../lib/db';
import { requireAuth } from '../../lib/auth';
import { enqueueSyncForSession, getSessionFor, upsertAttendance } from '../../lib/attendance';
import { generateUniqueCode, qrFor, ttlMinutes } from '../../lib/sessionCode';
import { handle, json, error, readJson, pathId, HttpError } from '../../lib/http';

export default handle(async (req) => {
  const user = requireAuth(req, 'admin', 'dosen');
  const id = pathId(req);
  const origin = new URL(req.url).origin;

  if (req.method === 'GET' && id) {
    // Detail satu sesi, termasuk kode & QR jika masih aktif
    const s = await getSessionFor(user, id);
    const active = s.code && s.status === 'open' && s.code_expires_at && new Date(s.code_expires_at) > new Date();
    return json({
      id: s.id,
      pertemuan_ke: s.pertemuan_ke,
      status: s.status,
      code: active ? s.code : null,
      code_expires_at: active ? s.code_expires_at : null,
      qr: active ? await qrFor(origin, s.code!) : null,
    });
  }

  if (req.method === 'GET') {
    const courseId = Number(new URL(req.url).searchParams.get('course_id'));
    if (!courseId) throw new HttpError(400, 'course_id wajib');
    if (user.role !== 'admin') {
      const ok = await db().query('SELECT 1 FROM courses WHERE id = $1 AND dosen_id = $2', [courseId, user.id]);
      if (!ok.rowCount) throw new HttpError(403, 'Bukan kelas Anda');
    }
    const { rows } = await db().query(
      `SELECT s.id, s.pertemuan_ke, s.tanggal::text AS tanggal, s.status,
              (SELECT count(*)::int FROM attendances a WHERE a.session_id = s.id) AS tercatat,
              (SELECT count(*)::int FROM enrollments e WHERE e.course_id = s.course_id) AS peserta
       FROM sessions s WHERE s.course_id = $1 ORDER BY s.pertemuan_ke DESC`,
      [courseId],
    );
    return json(rows);
  }

  if (req.method === 'POST') {
    const b = await readJson<{ course_id?: number; tanggal?: string }>(req);
    if (!b.course_id) throw new HttpError(400, 'course_id wajib');
    if (user.role !== 'admin') {
      const ok = await db().query('SELECT 1 FROM courses WHERE id = $1 AND dosen_id = $2', [b.course_id, user.id]);
      if (!ok.rowCount) throw new HttpError(403, 'Bukan kelas Anda');
    }
    const { rows } = await db().query(
      `INSERT INTO sessions (course_id, pertemuan_ke, tanggal)
       SELECT $1::int, COALESCE(MAX(pertemuan_ke), 0) + 1, COALESCE($2::date, CURRENT_DATE)
       FROM sessions WHERE course_id = $1::int
       RETURNING id, course_id, pertemuan_ke, tanggal::text AS tanggal, status`,
      [b.course_id, b.tanggal || null],
    );
    return json(rows[0], 201);
  }

  if (req.method === 'PATCH') {
    if (!id) throw new HttpError(400, 'ID wajib');
    const b = await readJson<{ action?: string; minutes?: number; tanggal?: string }>(req);
    const s = await getSessionFor(user, id);

    // Ubah tanggal pertemuan. Tanggal tampil di spreadsheet, jadi baris absensinya dikirim ulang.
    if (b.action === 'update') {
      const tgl = typeof b.tanggal === 'string' ? b.tanggal : '';
      const valid = /^\d{4}-\d{2}-\d{2}$/.test(tgl) && new Date(tgl + 'T00:00:00Z').toISOString().slice(0, 10) === tgl;
      if (!valid) throw new HttpError(400, 'Tanggal tidak valid (format YYYY-MM-DD)');
      await tx(async (c) => {
        await c.query('UPDATE sessions SET tanggal = $1 WHERE id = $2', [tgl, s.id]);
        if (s.tanggal !== tgl) await enqueueSyncForSession(c, s.id);
      });
      return json({ ok: true, tanggal: tgl });
    }

    // Buka (atau perbarui) kode absen mandiri
    if (b.action === 'code') {
      if (s.status === 'closed') throw new HttpError(409, 'Sesi sudah ditutup');
      const code = await generateUniqueCode();
      const { rows } = await db().query(
        `UPDATE sessions SET code = $1, code_expires_at = now() + make_interval(mins => $2)
         WHERE id = $3 RETURNING code, code_expires_at`,
        [code, ttlMinutes(b.minutes), s.id],
      );
      return json({ ...rows[0], qr: await qrFor(origin, rows[0].code) });
    }

    // Matikan kode tanpa menutup sesi
    if (b.action === 'code-off') {
      await db().query('UPDATE sessions SET code = NULL, code_expires_at = NULL WHERE id = $1', [s.id]);
      return json({ ok: true });
    }

    // Tutup sesi: yang belum tercatat otomatis ditandai Alpha
    if (b.action === 'close') {
      if (s.status === 'closed') throw new HttpError(409, 'Sesi sudah ditutup');
      const alpha = await tx(async (c) => {
        const missing = await c.query(
          `SELECT e.student_id FROM enrollments e
           WHERE e.course_id = $1
             AND NOT EXISTS (SELECT 1 FROM attendances a WHERE a.session_id = $2 AND a.student_id = e.student_id)`,
          [s.course_id, s.id],
        );
        for (const r of missing.rows) await upsertAttendance(c, s.id, r.student_id, 'Alpha', 'dosen');
        await c.query(`UPDATE sessions SET status = 'closed', code = NULL, code_expires_at = NULL WHERE id = $1`, [s.id]);
        return missing.rowCount ?? 0;
      });
      return json({ ok: true, ditandai_alpha: alpha });
    }
    throw new HttpError(400, "action harus 'update', 'code', 'code-off', atau 'close'");
  }

  // Hapus sesi: hanya sesi yang masih kosong (belum ada absensi), supaya data dan spreadsheet tetap konsisten.
  if (req.method === 'DELETE') {
    if (!id) throw new HttpError(400, 'ID wajib');
    const s = await getSessionFor(user, id);
    const r = await db().query(
      'DELETE FROM sessions WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM attendances WHERE session_id = $1)',
      [s.id],
    );
    if (!r.rowCount) throw new HttpError(409, 'Sesi ini sudah punya data absensi sehingga tidak bisa dihapus.');
    return json({ ok: true });
  }

  return error('Method tidak diizinkan', 405);
});

export const config: Config = { path: ['/api/sessions', '/api/sessions/:id'] };
