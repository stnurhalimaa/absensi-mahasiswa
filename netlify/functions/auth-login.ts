import type { Config } from '@netlify/functions';
import bcrypt from 'bcryptjs';
import { db } from '../../lib/db';
import { signToken } from '../../lib/auth';
import { handle, json, error, readJson } from '../../lib/http';

const MAX_FAILS = 5; // gagal berturut-turut sebelum dikunci
const WINDOW = '15 minutes'; // jendela penghitungan sekaligus lama penguncian

// Hash tiruan: dibandingkan saat email tidak ada, supaya waktu respons sama
// (tidak membocorkan email mana yang terdaftar).
const DUMMY_HASH = bcrypt.hashSync('tidak-dipakai', 10);

function clientIp(req: Request): string {
  return (
    req.headers.get('x-nf-client-connection-ip') ||
    req.headers.get('x-forwarded-for')?.split(',')[0].trim() ||
    'unknown'
  );
}

export default handle(async (req) => {
  if (req.method !== 'POST') return error('Method tidak diizinkan', 405);
  const { email, password } = await readJson<{ email?: string; password?: string }>(req);
  if (!email || !password) return error('Email dan password wajib diisi');

  // Kunci per (IP + email): penyerang dari satu IP tidak bisa mengunci akun korban dari IP lain
  const key = `${clientIp(req)}|${email.toLowerCase()}`;

  const lock = await db().query(
    'SELECT ceil(extract(epoch FROM (locked_until - now())) / 60)::int AS menit FROM login_attempts WHERE key = $1 AND locked_until > now()',
    [key],
  );
  if (lock.rows[0]) {
    return error(`Terlalu banyak percobaan gagal. Coba lagi dalam ${lock.rows[0].menit} menit.`, 429);
  }

  const { rows } = await db().query(
    'SELECT id, nama, email, role, password_hash FROM users WHERE lower(email) = lower($1)',
    [email],
  );
  const u = rows[0];
  const ok = await bcrypt.compare(password, u ? u.password_hash : DUMMY_HASH);

  if (!u || !ok) {
    // Hitung kegagalan. Jendela lama (>15 menit) dimulai ulang dari 1.
    await db().query(
      `INSERT INTO login_attempts (key, attempts, first_at) VALUES ($1, 1, now())
       ON CONFLICT (key) DO UPDATE SET
         attempts = CASE WHEN login_attempts.first_at < now() - interval '${WINDOW}' THEN 1 ELSE login_attempts.attempts + 1 END,
         first_at = CASE WHEN login_attempts.first_at < now() - interval '${WINDOW}' THEN now() ELSE login_attempts.first_at END,
         locked_until = CASE
           WHEN (CASE WHEN login_attempts.first_at < now() - interval '${WINDOW}' THEN 1 ELSE login_attempts.attempts + 1 END) >= $2
           THEN now() + interval '${WINDOW}' ELSE NULL END`,
      [key, MAX_FAILS],
    );
    // Bersih-bersih catatan lama agar tabel tidak membengkak
    await db().query(
      `DELETE FROM login_attempts WHERE first_at < now() - interval '1 day' AND (locked_until IS NULL OR locked_until < now())`,
    );
    // Pesan sama untuk email salah / password salah
    return error('Email atau password salah', 401);
  }

  await db().query('DELETE FROM login_attempts WHERE key = $1', [key]);
  const user = { id: u.id, nama: u.nama, email: u.email, role: u.role };
  return json({ token: signToken(user), user });
});

export const config: Config = { path: '/api/auth/login' };
