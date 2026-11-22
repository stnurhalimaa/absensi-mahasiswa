import type { Config } from '@netlify/functions';
import { requireAuth } from '../../lib/auth';
import { handle, json } from '../../lib/http';

export default handle(async (req) => {
  const user = requireAuth(req);
  return json({ user });
});

export const config: Config = { path: '/api/auth/me' };
