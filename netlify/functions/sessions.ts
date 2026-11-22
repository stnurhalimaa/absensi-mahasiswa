import type { Config } from '@netlify/functions';
import { db, tx } from '../../lib/db';
import { requireAuth } from '../../lib/auth';
import { getSessionFor, upsertAttendance } from '../../lib/attendance';
import { handle, json, error, readJson, pathId, HttpError } from '../../lib/http';

export default handle(async (req) => {
  const user = requireAuth(req, 'admin', 'dosen');
  const id = pathId(req);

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

  // Tutup sesi: yang belum tercatat otomatis ditandai Alpha
  if (req.method === 'PATCH') {
    if (!id) throw new HttpError(400, 'ID wajib');
    const b = await readJson<{ action?: string }>(req);
    if (b.action !== 'close') throw new HttpError(400, "action harus 'close'");
    const s = await getSessionFor(user, id);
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

  return error('Method tidak diizinkan', 405);
});

export const config: Config = { path: ['/api/sessions', '/api/sessions/:id'] };
