import type { Config } from '@netlify/functions';
import bcrypt from 'bcryptjs';
import { db } from '../../lib/db';
import { requireAuth } from '../../lib/auth';
import { handle, json, error, readJson, need, pathId, HttpError } from '../../lib/http';

// Admin: daftar, membuat, mengubah, dan menghapus akun (terutama dosen)
export default handle(async (req) => {
  const me = requireAuth(req, 'admin');
  const id = pathId(req);

  if (req.method === 'GET') {
    const role = new URL(req.url).searchParams.get('role');
    const { rows } = await db().query(
      `SELECT id, nama, email, role FROM users WHERE ($1::text IS NULL OR role = $1) ORDER BY nama`,
      [role],
    );
    return json(rows);
  }

  if (req.method === 'POST') {
    const b = await readJson(req);
    const nama = need(b.nama, 'Nama');
    const email = need(b.email, 'Email');
    const password = need(b.password, 'Password');
    const role = need(b.role, 'Role');
    if (!['admin', 'dosen', 'mahasiswa'].includes(role)) throw new HttpError(400, 'Role tidak valid');
    if (password.length < 8) throw new HttpError(400, 'Password minimal 8 karakter');
    const { rows } = await db().query(
      'INSERT INTO users (nama, email, password_hash, role) VALUES ($1,$2,$3,$4) RETURNING id, nama, email, role',
      [nama, email, await bcrypt.hash(password, 10), role],
    );
    return json(rows[0], 201);
  }

  // Ubah nama/email; password hanya diganti jika diisi. Peran sengaja tidak bisa diubah di sini.
  if (req.method === 'PUT') {
    if (!id) throw new HttpError(400, 'ID wajib');
    const b = await readJson(req);
    const nama = need(b.nama, 'Nama');
    const email = need(b.email, 'Email');
    const password = typeof b.password === 'string' ? b.password : '';
    if (password && password.length < 8) throw new HttpError(400, 'Password minimal 8 karakter');
    const { rows } = await db().query(
      `UPDATE users SET nama = $1, email = $2, password_hash = COALESCE($3, password_hash)
       WHERE id = $4 RETURNING id, nama, email, role`,
      [nama, email, password ? await bcrypt.hash(password, 10) : null, id],
    );
    if (!rows[0]) throw new HttpError(404, 'Akun tidak ditemukan');
    return json(rows[0]);
  }

  // Hapus akun. Mata kuliah yang diampu jadi tanpa pengampu, data mahasiswa tetap ada tanpa akun login.
  if (req.method === 'DELETE') {
    if (!id) throw new HttpError(400, 'ID wajib');
    if (id === me.id) throw new HttpError(409, 'Akun yang sedang dipakai tidak bisa dihapus');
    const target = await db().query('SELECT role FROM users WHERE id = $1', [id]);
    if (!target.rows[0]) throw new HttpError(404, 'Akun tidak ditemukan');
    if (target.rows[0].role === 'admin') {
      const n = await db().query("SELECT count(*)::int AS n FROM users WHERE role = 'admin'");
      if (n.rows[0].n <= 1) throw new HttpError(409, 'Admin terakhir tidak bisa dihapus');
    }
    await db().query('DELETE FROM users WHERE id = $1', [id]);
    return json({ ok: true });
  }
  return error('Method tidak diizinkan', 405);
});

export const config: Config = { path: ['/api/users', '/api/users/:id'] };
