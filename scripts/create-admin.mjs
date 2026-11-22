// Membuat akun admin sungguhan dengan password acak (ditampilkan sekali).
// Pakai: npm run create-admin -- email@domain.id "Nama Lengkap"
import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import pg from 'pg';

const [email, nama] = process.argv.slice(2);
if (!email || !nama) {
  console.error('Pakai: npm run create-admin -- email@domain.id "Nama Lengkap"');
  process.exit(1);
}
const password = randomBytes(12).toString('base64url');
const client = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await client.connect();
const r = await client.query(
  `INSERT INTO users (nama, email, password_hash, role) VALUES ($1,$2,$3,'admin') ON CONFLICT (email) DO NOTHING RETURNING id`,
  [nama, email, await bcrypt.hash(password, 10)],
);
await client.end();
if (!r.rowCount) {
  console.error('Email sudah terdaftar. Tidak ada yang diubah.');
  process.exit(1);
}
console.log(`Admin dibuat: ${email}\nPassword (catat sekarang, tidak ditampilkan lagi): ${password}`);
