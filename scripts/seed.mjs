// Membuat akun demo untuk pengembangan. JANGAN dipakai di produksi tanpa mengganti password.
import bcrypt from 'bcryptjs';
import pg from 'pg';

const password = process.env.SEED_PASSWORD || 'password123';
const accounts = [
  ['Admin', 'admin@absensi.local', 'admin'],
  ['Dosen Demo', 'dosen@absensi.local', 'dosen'],
  ['Mahasiswa Demo', 'mahasiswa@absensi.local', 'mahasiswa'],
];

const client = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await client.connect();
const hash = await bcrypt.hash(password, 10);
for (const [nama, email, role] of accounts) {
  await client.query(
    `INSERT INTO users (nama, email, password_hash, role) VALUES ($1,$2,$3,$4)
     ON CONFLICT (email) DO NOTHING`,
    [nama, email, hash, role],
  );
  console.log(`${role.padEnd(10)} ${email}`);
}
await client.end();
console.log(`Password semua akun: ${password}`);
