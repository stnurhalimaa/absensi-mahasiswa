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
// Data contoh: 1 mahasiswa (terhubung ke akun demo), 1 matkul milik dosen demo, 1 enrollment
await client.query(
  `INSERT INTO students (nim, nama, kelas, user_id)
   SELECT 'D0000001', 'Mahasiswa Demo', 'A', id FROM users WHERE email = 'mahasiswa@absensi.local'
   ON CONFLICT (nim) DO NOTHING`);
await client.query(
  `INSERT INTO courses (kode, nama, dosen_id)
   SELECT 'SISTER', 'Sistem Terdistribusi', id FROM users WHERE email = 'dosen@absensi.local'
   ON CONFLICT (kode) DO NOTHING`);
await client.query(
  `INSERT INTO enrollments (student_id, course_id)
   SELECT s.id, c.id FROM students s, courses c WHERE s.nim = 'D0000001' AND c.kode = 'SISTER'
   ON CONFLICT DO NOTHING`);
console.log('Data contoh: mahasiswa D0000001, matkul SISTER (terdaftar)');
await client.end();
console.log(`Password semua akun: ${password}`);
