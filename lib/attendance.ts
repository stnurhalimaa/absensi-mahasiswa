import type pg from 'pg';
import { db } from './db';
import type { AuthUser } from './auth';
import { HttpError } from './http';

export const STATUSES = ['Hadir', 'Izin', 'Sakit', 'Alpha'] as const;
export type Status = (typeof STATUSES)[number];

export interface SessionRow {
  id: number;
  course_id: number;
  pertemuan_ke: number;
  tanggal: string;
  code: string | null;
  code_expires_at: string | null;
  status: 'open' | 'closed';
  dosen_id: number | null;
}

// Ambil sesi + pastikan user berhak (admin, atau dosen pengampu matkul tsb)
export async function getSessionFor(user: AuthUser, sessionId: number): Promise<SessionRow> {
  const { rows } = await db().query(
    `SELECT s.*, s.tanggal::text AS tanggal, c.dosen_id FROM sessions s JOIN courses c ON c.id = s.course_id WHERE s.id = $1`,
    [sessionId],
  );
  const s = rows[0] as SessionRow | undefined;
  if (!s) throw new HttpError(404, 'Sesi tidak ditemukan');
  if (user.role !== 'admin' && s.dosen_id !== user.id) throw new HttpError(403, 'Bukan kelas Anda');
  return s;
}

// Simpan absensi DAN catat job sync, di transaksi yang sama (outbox pattern).
// Dipanggil dengan client transaksi dari tx(), sehingga keduanya sukses atau gagal bersama.
export async function upsertAttendance(
  c: pg.PoolClient,
  sessionId: number,
  studentId: number,
  status: Status,
  via: 'self' | 'dosen',
): Promise<number> {
  const r = await c.query(
    `INSERT INTO attendances (session_id, student_id, status, via)
     VALUES ($1,$2,$3,$4)
     ON CONFLICT (session_id, student_id)
     DO UPDATE SET status = EXCLUDED.status, via = EXCLUDED.via, waktu_catat = now()
     RETURNING id`,
    [sessionId, studentId, status, via],
  );
  const id: number = r.rows[0].id;
  await enqueueSync(c, id);
  return id;
}

// Jangan menumpuk job: kalau sudah ada job pending untuk absensi ini, cukup satu.
async function enqueueSync(c: pg.PoolClient, attendanceId: number) {
  await c.query(
    `INSERT INTO sync_queue (attendance_id)
     SELECT $1::int WHERE NOT EXISTS
       (SELECT 1 FROM sync_queue WHERE attendance_id = $1::int AND status = 'pending')`,
    [attendanceId],
  );
}

// Data yang tampil di spreadsheet (NIM/nama mahasiswa, tanggal sesi) berubah -> kirim ulang barisnya.
// Baris dikunci oleh ID absensi, jadi tulisan lama diperbarui, bukan ditambah.
export async function enqueueSyncForStudent(c: pg.PoolClient, studentId: number) {
  await c.query(
    `INSERT INTO sync_queue (attendance_id)
     SELECT a.id FROM attendances a
     WHERE a.student_id = $1
       AND NOT EXISTS (SELECT 1 FROM sync_queue q WHERE q.attendance_id = a.id AND q.status = 'pending')`,
    [studentId],
  );
}

export async function enqueueSyncForSession(c: pg.PoolClient, sessionId: number) {
  await c.query(
    `INSERT INTO sync_queue (attendance_id)
     SELECT a.id FROM attendances a
     WHERE a.session_id = $1
       AND NOT EXISTS (SELECT 1 FROM sync_queue q WHERE q.attendance_id = a.id AND q.status = 'pending')`,
    [sessionId],
  );
}

// Absen mandiri: hanya menyimpan jika belum ada catatan (tidak menimpa keputusan dosen).
// Mengembalikan null jika sudah ada catatan.
export async function insertSelfAttendance(
  c: pg.PoolClient,
  sessionId: number,
  studentId: number,
): Promise<number | null> {
  const r = await c.query(
    `INSERT INTO attendances (session_id, student_id, status, via)
     VALUES ($1,$2,'Hadir','self')
     ON CONFLICT (session_id, student_id) DO NOTHING
     RETURNING id`,
    [sessionId, studentId],
  );
  if (!r.rows[0]) return null;
  await enqueueSync(c, r.rows[0].id);
  return r.rows[0].id;
}
