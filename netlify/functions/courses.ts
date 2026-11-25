import type { Config } from '@netlify/functions';
import { db } from '../../lib/db';
import { requireAuth } from '../../lib/auth';
import { handle, json, error, readJson, need, pathId, HttpError } from '../../lib/http';

export default handle(async (req) => {
  const user = requireAuth(req);
  const id = pathId(req);

  if (req.method === 'GET') {
    // Admin: semua matkul. Dosen: yang diampu. Mahasiswa: yang diikuti.
    const base = `SELECT c.id, c.kode, c.nama, c.dosen_id, u.nama AS dosen_nama
                  FROM courses c LEFT JOIN users u ON u.id = c.dosen_id`;
    let rows;
    if (user.role === 'admin') {
      rows = (await db().query(`${base} ORDER BY c.kode`)).rows;
    } else if (user.role === 'dosen') {
      rows = (await db().query(`${base} WHERE c.dosen_id = $1 ORDER BY c.kode`, [user.id])).rows;
    } else {
      rows = (await db().query(
        `${base} JOIN enrollments e ON e.course_id = c.id
         JOIN students s ON s.id = e.student_id AND s.user_id = $1 ORDER BY c.kode`,
        [user.id],
      )).rows;
    }
    return json(rows);
  }

  if (user.role !== 'admin') throw new HttpError(403, 'Hanya admin');

  const dosenId = (v: unknown) => (v === null || v === '' || v === undefined ? null : Number(v));

  if (req.method === 'POST') {
    const b = await readJson(req);
    const { rows } = await db().query(
      'INSERT INTO courses (kode, nama, dosen_id) VALUES ($1,$2,$3) RETURNING id, kode, nama, dosen_id',
      [need(b.kode, 'Kode'), need(b.nama, 'Nama'), dosenId(b.dosen_id)],
    );
    return json(rows[0], 201);
  }

  if (req.method === 'PUT') {
    if (!id) throw new HttpError(400, 'ID wajib');
    const b = await readJson(req);
    const kode = need(b.kode, 'Kode');
    const cur = await db().query('SELECT kode FROM courses WHERE id = $1', [id]);
    if (!cur.rows[0]) throw new HttpError(404, 'Mata kuliah tidak ditemukan');
    // Nama tab spreadsheet memakai kode. Mengubahnya setelah ada data akan meninggalkan tab lama yang usang.
    if (cur.rows[0].kode !== kode) {
      const has = await db().query(
        'SELECT 1 FROM attendances a JOIN sessions s ON s.id = a.session_id WHERE s.course_id = $1 LIMIT 1',
        [id],
      );
      if (has.rowCount) {
        throw new HttpError(409, 'Kode tidak bisa diubah karena sudah ada data absensi (tab spreadsheet memakai kode). Nama dan dosen pengampu tetap bisa diubah.');
      }
    }
    const { rows } = await db().query(
      'UPDATE courses SET kode = $1, nama = $2, dosen_id = $3 WHERE id = $4 RETURNING id, kode, nama, dosen_id',
      [kode, need(b.nama, 'Nama'), dosenId(b.dosen_id), id],
    );
    return json(rows[0]);
  }

  if (req.method === 'DELETE') {
    if (!id) throw new HttpError(400, 'ID wajib');
    const r = await db().query('DELETE FROM courses WHERE id = $1', [id]);
    if (!r.rowCount) throw new HttpError(404, 'Mata kuliah tidak ditemukan');
    return json({ ok: true });
  }
  return error('Method tidak diizinkan', 405);
});

export const config: Config = { path: ['/api/courses', '/api/courses/:id'] };
