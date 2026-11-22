import type { Config } from '@netlify/functions';
import { processQueue } from '../../lib/sync';

// Dijalankan Netlify tiap menit (hanya aktif di situs yang sudah di-deploy)
export default async () => {
  const s = await processQueue();
  if (s.diproses) console.log('sync:', JSON.stringify(s));
};

export const config: Config = { schedule: '* * * * *' };
