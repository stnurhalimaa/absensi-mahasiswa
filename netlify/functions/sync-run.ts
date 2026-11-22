import type { Config } from '@netlify/functions';
import { requireAuth } from '../../lib/auth';
import { processQueue } from '../../lib/sync';
import { handle, json, error } from '../../lib/http';

// Admin memicu sinkronisasi sekarang juga (berguna saat dev/demo)
export default handle(async (req) => {
  if (req.method !== 'POST') return error('Method tidak diizinkan', 405);
  requireAuth(req, 'admin');
  return json(await processQueue());
});

export const config: Config = { path: '/api/sync/run' };
