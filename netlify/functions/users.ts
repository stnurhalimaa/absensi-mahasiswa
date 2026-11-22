import type { Config } from '@netlify/functions';
import bcrypt from 'bcryptjs';
import { db } from '../../lib/db';
import { requireAuth } from '../../lib/auth';
import { handle, json, error, readJson, need, HttpError } from '../../lib/http';

// Admin: daftar akun dan membuat akun (terutama dosen)
export default handle(async (req) => {
  requireAuth(req, 'admin');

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
  return error('Method tidak diizinkan', 405);
});

export const config: Config = { path: '/api/users' };
