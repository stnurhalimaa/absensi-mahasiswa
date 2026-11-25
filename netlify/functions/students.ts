import type { Config } from '@netlify/functions';
import bcrypt from 'bcryptjs';
import { db, tx } from '../../lib/db';
import { requireAuth } from '../../lib/auth';
import { enqueueSyncForStudent } from '../../lib/attendance';
import { handle, json, error, readJson, need, pathId, HttpError } from '../../lib/http';

export default handle(async (req) => {
  const user = requireAuth(req, 'admin', 'dosen');
  const id = pathId(req);

  if (req.method === 'GET') {
    const { rows } = await db().query(
      `SELECT s.id, s.nim, s.nama, s.kelas, s.user_id, u.email
       FROM students s LEFT JOIN users u ON u.id = s.user_id ORDER BY s.nim`,
    );
    return json(rows);
  }

  if (user.role !== 'admin') throw new HttpError(403, 'Hanya admin');

  if (req.method === 'POST') {
    const b = await readJson(req);
    const nim = need(b.nim, 'NIM');
    const nama = need(b.nama, 'Nama');
    const kelas = typeof b.kelas === 'string' ? b.kelas.trim() || null : null;
    const email = typeof b.email === 'string' ? b.email.trim() : '';
    const password = typeof b.password === 'string' ? b.password : '';

    const student = await tx(async (c) => {
      let userId: number | null = null;
      // Jika email + password diisi, sekaligus buat akun login mahasiswa
      if (email || password) {
        if (!email || password.length < 8) throw new HttpError(400, 'Akun login butuh email dan password min. 8 karakter');
        const u = await c.query(
          `INSERT INTO users (nama, email, password_hash, role) VALUES ($1,$2,$3,'mahasiswa') RETURNING id`,
          [nama, email, await bcrypt.hash(password, 10)],
        );
        userId = u.rows[0].id;
      }
      const r = await c.query(
        'INSERT INTO students (nim, nama, kelas, user_id) VALUES ($1,$2,$3,$4) RETURNING id, nim, nama, kelas, user_id',
        [nim, nama, kelas, userId],
      );
      return r.rows[0];
    });
    return json(student, 201);
  }

  if (req.method === 'PUT') {
    if (!id) throw new HttpError(400, 'ID wajib');
    const b = await readJson(req);
    const nim = need(b.nim, 'NIM');
    const nama = need(b.nama, 'Nama');
    const kelas = typeof b.kelas === 'string' ? b.kelas.trim() || null : null;
    const email = typeof b.email === 'string' ? b.email.trim() : '';
    const password = typeof b.password === 'string' ? b.password : '';
    if (password && password.length < 8) throw new HttpError(400, 'Password minimal 8 karakter');

    const student = await tx(async (c) => {
      const cur = await c.query('SELECT nim, nama, user_id FROM students WHERE id = $1 FOR UPDATE', [id]);
      const old = cur.rows[0];
      if (!old) throw new HttpError(404, 'Mahasiswa tidak ditemukan');
      let userId: number | null = old.user_id;
      if (userId) {
        // Akun sudah ada: samakan nama, ganti email/password hanya jika diisi
        await c.query(
          `UPDATE users SET nama = $1, email = COALESCE(NULLIF($2, ''), email), password_hash = COALESCE($3, password_hash) WHERE id = $4`,
          [nama, email, password ? await bcrypt.hash(password, 10) : null, userId],
        );
      } else if (email || password) {
        if (!email || password.length < 8) throw new HttpError(400, 'Akun login butuh email dan password min. 8 karakter');
        const u = await c.query(
          `INSERT INTO users (nama, email, password_hash, role) VALUES ($1,$2,$3,'mahasiswa') RETURNING id`,
          [nama, email, await bcrypt.hash(password, 10)],
        );
        userId = u.rows[0].id;
      }
      const r = await c.query(
        `UPDATE students SET nim = $1, nama = $2, kelas = $3, user_id = $4 WHERE id = $5
         RETURNING id, nim, nama, kelas, user_id`,
        [nim, nama, kelas, userId, id],
      );
      // NIM/nama tampil di spreadsheet: kirim ulang baris absensi mahasiswa ini
      if (old.nim !== nim || old.nama !== nama) await enqueueSyncForStudent(c, id);
      return r.rows[0];
    });
    return json(student);
  }

  if (req.method === 'DELETE') {
    if (!id) throw new HttpError(400, 'ID wajib');
    const r = await db().query('DELETE FROM students WHERE id = $1', [id]);
    if (!r.rowCount) throw new HttpError(404, 'Mahasiswa tidak ditemukan');
    return json({ ok: true });
  }
  return error('Method tidak diizinkan', 405);
});

export const config: Config = { path: ['/api/students', '/api/students/:id'] };
