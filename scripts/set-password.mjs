// Mengganti password akun YANG SUDAH ADA dengan password acak yang kuat.
// Password TIDAK dicetak ke layar: ditulis ke .admin-password.local (izin 600, diabaikan git).
// Pakai: npm run set-password -- email@domain.id
import { randomBytes } from 'node:crypto';
import { writeFileSync, chmodSync } from 'node:fs';
import bcrypt from 'bcryptjs';
import pg from 'pg';

const email = process.argv[2];
if (!email) { console.error('Pakai: npm run set-password -- email@domain.id'); process.exit(1); }
const password = randomBytes(12).toString('base64url');
const client = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await client.connect();
const r = await client.query('UPDATE users SET password_hash = $1 WHERE email = $2 RETURNING role', [await bcrypt.hash(password, 10), email]);
// bersihkan pembatasan login lama untuk akun ini
await client.query("DELETE FROM login_attempts WHERE key LIKE $1", ['%|' + email.toLowerCase()]);
await client.end();
if (!r.rowCount) { console.error('Email tidak ditemukan. Tidak ada yang diubah.'); process.exit(1); }
const file = '.admin-password.local';
writeFileSync(file, `Email    : ${email}\nPassword : ${password}\n\n(Catat lalu HAPUS file ini.)\n`, { mode: 0o600 });
chmodSync(file, 0o600);
console.log(`Password untuk ${email} (peran: ${r.rows[0].role}) sudah diganti.\nPassword baru ditulis ke ${file} (tidak ditampilkan di layar). Buka file itu, catat, lalu hapus.`);
