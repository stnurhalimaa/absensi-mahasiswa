import jwt from 'jsonwebtoken';
import { HttpError } from './http';

export type Role = 'admin' | 'dosen' | 'mahasiswa';
export interface AuthUser {
  id: number;
  nama: string;
  email: string;
  role: Role;
}

function secret(): string {
  const s = process.env.JWT_SECRET;
  if (!s || s.length < 16) throw new Error('JWT_SECRET belum diset / terlalu pendek');
  return s;
}

export function signToken(user: AuthUser): string {
  return jwt.sign(user, secret(), { expiresIn: '8h' });
}

// Verifikasi header "Authorization: Bearer <token>", opsional batasi role
export function requireAuth(req: Request, ...roles: Role[]): AuthUser {
  const header = req.headers.get('authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) throw new HttpError(401, 'Belum login');
  let user: AuthUser;
  try {
    const p = jwt.verify(token, secret()) as AuthUser;
    user = { id: p.id, nama: p.nama, email: p.email, role: p.role };
  } catch {
    throw new HttpError(401, 'Token tidak valid atau kedaluwarsa');
  }
  if (roles.length && !roles.includes(user.role)) {
    throw new HttpError(403, 'Tidak punya akses ke fitur ini');
  }
  return user;
}
