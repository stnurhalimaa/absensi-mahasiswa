import { randomInt } from 'node:crypto';
import QRCode from 'qrcode';
import { db } from './db';

// Tanpa karakter yang mirip (0/O, 1/I) agar mudah diketik
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function ttlMinutes(override?: unknown): number {
  const fromEnv = Number(process.env.SESSION_CODE_TTL_MINUTES) || 15;
  const n = Number(override);
  return Number.isFinite(n) && n >= 1 && n <= 180 ? Math.floor(n) : fromEnv;
}

// Buat kode unik di antara semua kode yang masih aktif
export async function generateUniqueCode(): Promise<string> {
  for (let i = 0; i < 10; i++) {
    let code = '';
    for (let j = 0; j < 6; j++) code += ALPHABET[randomInt(ALPHABET.length)];
    const { rowCount } = await db().query(
      `SELECT 1 FROM sessions WHERE code = $1 AND status = 'open' AND code_expires_at > now()`,
      [code],
    );
    if (!rowCount) return code;
  }
  throw new Error('Gagal membuat kode unik');
}

export async function qrFor(origin: string, code: string): Promise<string> {
  return QRCode.toDataURL(`${origin}/absen.html?code=${code}`, { margin: 1, width: 480, color: { dark: '#1b2559', light: '#ffffff' } });
}
