export function json(data: unknown, status = 200): Response {
  return Response.json(data, { status });
}

export function error(message: string, status = 400): Response {
  return Response.json({ error: message }, { status });
}

export async function readJson<T = Record<string, unknown>>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw new HttpError(400, 'Body harus berupa JSON yang valid');
  }
}

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

// Bungkus handler agar HttpError otomatis jadi respons yang rapi
export function handle(fn: (req: Request) => Promise<Response>) {
  return async (req: Request): Promise<Response> => {
    try {
      return await fn(req);
    } catch (e) {
      if (e instanceof HttpError) return error(e.message, e.status);
      const code = (e as { code?: string }).code;
      if (code === '23505') return error('Data sudah ada (duplikat)', 409);
      if (code === '23503') return error('Data terkait tidak ditemukan / masih dipakai', 409);
      if (code === '23514') return error('Nilai tidak valid', 400);
      console.error(e);
      return error('Terjadi kesalahan pada server', 500);
    }
  };
}

// Ambil id numerik dari akhir path, mis. /api/students/12 -> 12 (null jika tidak ada)
export function pathId(req: Request): number | null {
  const last = new URL(req.url).pathname.split('/').filter(Boolean).pop() ?? '';
  return /^\d+$/.test(last) ? Number(last) : null;
}

export function need(value: unknown, label: string): string {
  const v = typeof value === 'string' ? value.trim() : '';
  if (!v) throw new HttpError(400, `${label} wajib diisi`);
  return v;
}
