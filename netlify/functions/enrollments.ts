import type { Config } from '@netlify/functions';
import { db } from '../../lib/db';
import { requireAuth } from '../../lib/auth';
import { handle, json, error, readJson, HttpError } from '../../lib/http';

export default handle(async (req) => {
  const user = requireAuth(req, 'admin', 'dosen');
  const url = new URL(req.url);

  // Dosen hanya boleh melihat kelas yang ia ampu
  async function assertAccess(courseId: number) {
    if (user.role === 'admin') return;
    const r = await db().query('SELECT 1 FROM courses WHERE id = $1 AND dosen_id = $2', [courseId, user.id]);
    if (!r.rowCount) throw new HttpError(403, 'Bukan kelas Anda');
  }

  if (req.method === 'GET') {
    const courseId = Number(url.searchParams.get('course_id'));
    if (!courseId) throw new HttpError(400, 'course_id wajib');
    await assertAccess(courseId);
    const { rows } = await db().query(
      `SELECT s.id, s.nim, s.nama, s.kelas FROM enrollments e
       JOIN students s ON s.id = e.student_id WHERE e.course_id = $1 ORDER BY s.nim`,
      [courseId],
    );
    return json(rows);
  }

  if (user.role !== 'admin') throw new HttpError(403, 'Hanya admin');

  if (req.method === 'POST') {
    const b = await readJson<{ course_id?: number; student_id?: number }>(req);
    if (!b.course_id || !b.student_id) throw new HttpError(400, 'course_id dan student_id wajib');
    await db().query(
      'INSERT INTO enrollments (student_id, course_id) VALUES ($1,$2) ON CONFLICT DO NOTHING',
      [b.student_id, b.course_id],
    );
    return json({ ok: true }, 201);
  }

  if (req.method === 'DELETE') {
    const courseId = Number(url.searchParams.get('course_id'));
    const studentId = Number(url.searchParams.get('student_id'));
    if (!courseId || !studentId) throw new HttpError(400, 'course_id dan student_id wajib');
    await db().query('DELETE FROM enrollments WHERE course_id = $1 AND student_id = $2', [courseId, studentId]);
    return json({ ok: true });
  }
  return error('Method tidak diizinkan', 405);
});

export const config: Config = { path: '/api/enrollments' };
