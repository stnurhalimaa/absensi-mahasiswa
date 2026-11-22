import type { Config } from '@netlify/functions';
import { db, tx } from '../../lib/db';
import { requireAuth } from '../../lib/auth';
import { getSessionFor, upsertAttendance, STATUSES, type Status } from '../../lib/attendance';
import { handle, json, error, readJson, HttpError } from '../../lib/http';

export default handle(async (req) => {
  const user = requireAuth(req, 'admin', 'dosen');

  // Daftar peserta kelas + status absensinya di sesi ini (null = belum tercatat)
  if (req.method === 'GET') {
    const sessionId = Number(new URL(req.url).searchParams.get('session_id'));
    if (!sessionId) throw new HttpError(400, 'session_id wajib');
    const s = await getSessionFor(user, sessionId);
    const { rows } = await db().query(
      `SELECT st.id AS student_id, st.nim, st.nama, a.status, a.via
       FROM enrollments e
       JOIN students st ON st.id = e.student_id
       LEFT JOIN attendances a ON a.student_id = st.id AND a.session_id = $1
       WHERE e.course_id = $2 ORDER BY st.nim`,
      [sessionId, s.course_id],
    );
    return json({
      session: { id: s.id, pertemuan_ke: s.pertemuan_ke, tanggal: s.tanggal, status: s.status },
      rows,
    });
  }

  // Simpan banyak absensi sekaligus (dosen mengisi / mengubah manual)
  if (req.method === 'POST') {
    const b = await readJson<{ session_id?: number; records?: { student_id: number; status: string }[] }>(req);
    if (!b.session_id || !Array.isArray(b.records) || !b.records.length) {
      throw new HttpError(400, 'session_id dan records wajib');
    }
    const s = await getSessionFor(user, b.session_id);
    for (const r of b.records) {
      if (!STATUSES.includes(r.status as Status)) throw new HttpError(400, `Status tidak valid: ${r.status}`);
    }
    const ids = b.records.map((r) => r.student_id);
    const enrolled = await db().query(
      'SELECT student_id FROM enrollments WHERE course_id = $1 AND student_id = ANY($2::int[])',
      [s.course_id, ids],
    );
    if (enrolled.rowCount !== new Set(ids).size) throw new HttpError(400, 'Ada mahasiswa yang bukan peserta kelas ini');

    await tx(async (c) => {
      for (const r of b.records!) await upsertAttendance(c, s.id, r.student_id, r.status as Status, 'dosen');
    });
    return json({ ok: true, disimpan: b.records.length });
  }

  return error('Method tidak diizinkan', 405);
});

export const config: Config = { path: '/api/attendance' };
