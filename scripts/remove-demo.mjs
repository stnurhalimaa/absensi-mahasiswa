// Menghapus akun & data DEMO dari seed (admin/dosen/mahasiswa @absensi.local, mhs D0000001).
// Data milik Anda sendiri tidak disentuh. Jalankan dengan: npm run remove-demo -- --yes
import pg from 'pg';

if (!process.argv.includes('--yes')) {
  console.log('Perintah ini MENGHAPUS akun demo (*@absensi.local), mahasiswa D0000001 dan matkul SISTER beserta sesinya.');
  console.log('Pastikan sudah punya admin sungguhan (npm run create-admin). Tambahkan --yes untuk melanjutkan.');
  process.exit(0);
}
const client = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await client.connect();
const admins = await client.query("SELECT count(*)::int n FROM users WHERE role='admin' AND email NOT LIKE '%@absensi.local'");
if (!admins.rows[0].n) {
  console.error('Dibatalkan: belum ada admin selain akun demo. Jalankan npm run create-admin dulu.');
  process.exit(1);
}
await client.query("DELETE FROM courses WHERE kode = 'SISTER'");
await client.query("DELETE FROM students WHERE nim = 'D0000001'");
const r = await client.query("DELETE FROM users WHERE email LIKE '%@absensi.local'");
await client.end();
console.log(`Selesai. Akun demo dihapus: ${r.rowCount}`);
