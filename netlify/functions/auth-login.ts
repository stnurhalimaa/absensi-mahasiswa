import type { Config } from '@netlify/functions';
import bcrypt from 'bcryptjs';
import { db } from '../../lib/db';
import { signToken } from '../../lib/auth';
import { handle, json, error, readJson } from '../../lib/http';

export default handle(async (req) => {
  if (req.method !== 'POST') return error('Method tidak diizinkan', 405);
  const { email, password } = await readJson<{ email?: string; password?: string }>(req);
  if (!email || !password) return error('Email dan password wajib diisi');

  const { rows } = await db().query(
    'SELECT id, nama, email, role, password_hash FROM users WHERE lower(email) = lower($1)',
    [email],
  );
  const u = rows[0];
  // Pesan sama untuk email salah / password salah (tidak membocorkan akun mana yang ada)
  if (!u || !(await bcrypt.compare(password, u.password_hash))) {
    return error('Email atau password salah', 401);
  }
  const user = { id: u.id, nama: u.nama, email: u.email, role: u.role };
  return json({ token: signToken(user), user });
});

export const config: Config = { path: '/api/auth/login' };
