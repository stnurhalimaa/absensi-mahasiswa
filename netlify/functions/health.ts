import type { Config } from '@netlify/functions';
import { db } from '../../lib/db';

export default async () => {
  const checks: Record<string, string> = {
    api: 'ok',
    database: 'belum dicek',
    google_env: process.env.GOOGLE_SPREADSHEET_ID ? 'terisi' : 'kosong',
  };
  try {
    await db().query('SELECT 1');
    checks.database = 'ok';
  } catch (e) {
    checks.database = 'gagal: ' + (e as Error).message;
  }
  return Response.json(checks);
};

export const config: Config = { path: '/api/health' };
