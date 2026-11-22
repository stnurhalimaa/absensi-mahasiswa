import type { Config } from '@netlify/functions';
import { db, tx } from '../../lib/db';
import { requireAuth } from '../../lib/auth';
import { insertSelfAttendance } from '../../lib/attendance';
import { handle, json, error, readJson, need, HttpError } from '../../lib/http';

// Mahasiswa absen mandiri dengan kode sesi
export default handle(async (req) => {
  if (req.method !== 'POST') return error('Method tidak diizinkan', 405);
  const user = requireAuth(req, 'mahasiswa');
  const code = need((await readJson(req)).code, 'Kode').toUpperCase();

  const stu = await db().query('SELECT id, nama FROM students WHERE user_id = $1', [user.id]);
  if (!stu.rows[0]) throw new HttpError(403, 'Akun Anda belum terhubung ke data mahasiswa. Hubungi admin.');
  const student = stu.rows[0];

  const { rows } = await db().query(
    `SELECT s.id, s.pertemuan_ke, s.course_id, c.kode, c.nama AS matkul
     FROM sessions s JOIN courses c ON c.id = s.course_id
     WHERE s.code = $1 AND s.status = 'open' AND s.code_expires_at > now()`,
    [code],
  );
  const session = rows[0];
  if (!session) throw new HttpError(400, 'Kode tidak valid atau sudah kedaluwarsa');

  const enrolled = await db().query(
    'SELECT 1 FROM enrollments WHERE student_id = $1 AND course_id = $2',
    [student.id, session.course_id],
  );
  if (!enrolled.rowCount) throw new HttpError(403, 'Anda tidak terdaftar di kelas ini');

  const attId = await tx((c) => insertSelfAttendance(c, session.id, student.id));
  if (attId === null) throw new HttpError(409, 'Anda sudah tercatat di pertemuan ini');

  return json({
    ok: true,
    matkul: `${session.kode} - ${session.matkul}`,
    pertemuan_ke: session.pertemuan_ke,
    status: 'Hadir',
  });
});

export const config: Config = { path: '/api/checkin' };
