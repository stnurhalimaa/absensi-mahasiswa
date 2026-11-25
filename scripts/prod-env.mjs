// Menyusun daftar variabel lingkungan untuk Netlify dari .env lokal, SIAP DIUNGGAH (tidak dicetak ke layar).
// Hasil: .netlify-env.local (diabaikan git). Di Netlify: Site configuration > Environment variables >
// Add a variable > "Import from a .env file". JWT_SECRET dibuat BARU (berbeda dari lokal).
import { randomBytes, createPrivateKey } from 'node:crypto';
import { writeFileSync, chmodSync } from 'node:fs';

const need = ['DATABASE_URL', 'GOOGLE_SERVICE_ACCOUNT_EMAIL', 'GOOGLE_PRIVATE_KEY', 'GOOGLE_SPREADSHEET_ID'];
const optional = ['TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID', 'SYNC_MAX_ATTEMPTS', 'SESSION_CODE_TTL_MINUTES'];
const problems = [];

const clean = (v) => String(v ?? '').trim().replace(/^"|"$/g, '').replace(/",?$/, '');
const env = {};
for (const k of [...need, ...optional]) { const v = clean(process.env[k]); if (v) env[k] = v; }
for (const k of need) if (!env[k]) problems.push(`${k} kosong di .env`);

// kunci privat: satu baris, "\\n" literal, tanpa kutip/koma
if (env.GOOGLE_PRIVATE_KEY) {
  const oneLine = env.GOOGLE_PRIVATE_KEY.replace(/\r?\n/g, '\\n');
  try { createPrivateKey(oneLine.replace(/\\n/g, '\n')); } catch (e) { problems.push('GOOGLE_PRIVATE_KEY tidak valid: ' + e.message); }
  env.GOOGLE_PRIVATE_KEY = oneLine;
}
if (env.DATABASE_URL && !/:6543\//.test(env.DATABASE_URL)) problems.push('DATABASE_URL bukan Transaction pooler (port 6543)');
env.JWT_SECRET = randomBytes(48).toString('base64url');

if (problems.length) { console.error('Ada masalah, file tidak dibuat:\n- ' + problems.join('\n- ')); process.exit(1); }
const file = '.netlify-env.local';
writeFileSync(file, Object.entries(env).map(([k, v]) => `${k}=${v}`).join('\n') + '\n', { mode: 0o600 });
chmodSync(file, 0o600);
console.log(`Dibuat: ${file} (izin 600, diabaikan git). Isi (nilai disembunyikan):`);
for (const [k, v] of Object.entries(env)) console.log(`  ${k.padEnd(30)} ${String(v.length).padStart(4)} karakter`);
for (const k of optional) if (!env[k]) console.log(`  ${k.padEnd(30)} (tidak diisi, opsional)`);
console.log('JWT_SECRET baru dibuat, berbeda dari lokal.');
