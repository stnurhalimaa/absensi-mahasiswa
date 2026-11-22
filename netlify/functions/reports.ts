import type { Config } from '@netlify/functions';
import { db } from '../../lib/db';
import { requireAuth } from '../../lib/auth';
import { handle, json, error, HttpError } from '../../lib/http';

// Definisi "pertemuan terhitung": sesi yang sudah ditutup ATAU sudah ada absensi tercatat.
// Sesi yang baru dibuat dan masih kosong tidak menurunkan persentase siapa pun.
// Persentase kehadiran = Hadir / pertemuan terhitung (Izin dan Sakit tidak dihitung hadir).
const COUNTED = `(s.status = 'closed' OR EXISTS (SELECT 1 FROM attendances x WHERE x.session_id = s.id))`;
const AMBANG = 75; // batas "berisiko", dalam persen

const persen = (hadir: number, total: number) => (total ? Math.round((hadir * 1000) / total) / 10 : null);

// Cegah CSV injection: sel yang diawali = + - @ dianggap rumus oleh Excel/Sheets
function csvCell(v: unknown): string {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export default handle(async (req) => {
  if (req.method !== 'GET') return error('Method tidak diizinkan', 405);
  const user = requireAuth(req);
  const url = new URL(req.url);
  // Cocokkan nama laporan di path, bukan segmen terakhir: `netlify dev` bisa mencoba ulang
  // dengan akhiran seperti /index.htm saat menerima 403/404, dan itu tidak boleh mengubah hasil.
  const action = url.pathname.match(/\/reports\/(course|me|overview)(?:\/|$)/)?.[1];

  // ---------- Rekap per mata kuliah (dosen pengampu / admin) ----------
  if (action === 'course') {
    if (user.role === 'mahasiswa') throw new HttpError(403, 'Tidak punya akses ke fitur ini');
    const courseId = Number(url.searchParams.get('course_id'));
    if (!courseId) throw new HttpError(400, 'course_id wajib');
    const c = await db().query('SELECT id, kode, nama, dosen_id FROM courses WHERE id = $1', [courseId]);
    const course = c.rows[0];
    if (!course) throw new HttpError(404, 'Mata kuliah tidak ditemukan');
    if (user.role === 'dosen' && course.dosen_id !== user.id) throw new HttpError(403, 'Bukan kelas Anda');

    const totalQ = await db().query(
      `SELECT count(*)::int AS n FROM sessions s WHERE s.course_id = $1 AND ${COUNTED}`,
      [courseId],
    );
    const total: number = totalQ.rows[0].n;

    const { rows } = await db().query(
      `SELECT st.id, st.nim, st.nama,
              count(a.id) FILTER (WHERE a.status = 'Hadir')::int AS hadir,
              count(a.id) FILTER (WHERE a.status = 'Izin')::int  AS izin,
              count(a.id) FILTER (WHERE a.status = 'Sakit')::int AS sakit,
              count(a.id) FILTER (WHERE a.status = 'Alpha')::int AS alpha
       FROM enrollments e
       JOIN students st ON st.id = e.student_id
       LEFT JOIN attendances a ON a.student_id = st.id
         AND a.session_id IN (SELECT s.id FROM sessions s WHERE s.course_id = $1 AND ${COUNTED})
       WHERE e.course_id = $1
       GROUP BY st.id ORDER BY st.nim`,
      [courseId],
    );
    const mahasiswa = rows.map((r) => ({ ...r, persen: persen(r.hadir, total), berisiko: total > 0 && r.hadir * 100 < AMBANG * total }));

    if (url.searchParams.get('format') === 'csv') {
      const head = ['NIM', 'Nama', 'Hadir', 'Izin', 'Sakit', 'Alpha', 'Total Pertemuan', 'Persen Hadir (%)'];
      const lines = [head, ...mahasiswa.map((m) => [m.nim, m.nama, m.hadir, m.izin, m.sakit, m.alpha, total, m.persen ?? ''])];
      const body = '﻿' + lines.map((l) => l.map(csvCell).join(',')).join('\r\n');
      return new Response(body, {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="rekap-${course.kode.replace(/[^\w-]/g, '_')}.csv"`,
        },
      });
    }

    const tren = await db().query(
      `SELECT s.pertemuan_ke, s.tanggal::text AS tanggal, s.status,
              count(a.id) FILTER (WHERE a.status = 'Hadir')::int AS hadir,
              (SELECT count(*)::int FROM enrollments WHERE course_id = s.course_id) AS peserta
       FROM sessions s LEFT JOIN attendances a ON a.session_id = s.id
       WHERE s.course_id = $1 GROUP BY s.id ORDER BY s.pertemuan_ke`,
      [courseId],
    );
    return json({ course: { id: course.id, kode: course.kode, nama: course.nama }, total_pertemuan: total, ambang: AMBANG, mahasiswa, tren: tren.rows });
  }

  // ---------- Riwayat & rekap milik mahasiswa sendiri ----------
  if (action === 'me') {
    if (user.role !== 'mahasiswa') throw new HttpError(403, 'Khusus mahasiswa');
    const st = await db().query('SELECT id, nim, nama FROM students WHERE user_id = $1', [user.id]);
    if (!st.rows[0]) throw new HttpError(403, 'Akun Anda belum terhubung ke data mahasiswa. Hubungi admin.');
    const sid = st.rows[0].id;

    const per = await db().query(
      `SELECT c.id, c.kode, c.nama,
              (SELECT count(*)::int FROM sessions s WHERE s.course_id = c.id AND ${COUNTED}) AS total,
              count(a.id) FILTER (WHERE a.status = 'Hadir')::int AS hadir,
              count(a.id) FILTER (WHERE a.status = 'Izin')::int  AS izin,
              count(a.id) FILTER (WHERE a.status = 'Sakit')::int AS sakit,
              count(a.id) FILTER (WHERE a.status = 'Alpha')::int AS alpha
       FROM enrollments e JOIN courses c ON c.id = e.course_id
       LEFT JOIN attendances a ON a.student_id = e.student_id
         AND a.session_id IN (SELECT s.id FROM sessions s WHERE s.course_id = c.id AND ${COUNTED})
       WHERE e.student_id = $1 GROUP BY c.id ORDER BY c.kode`,
      [sid],
    );
    const riwayat = await db().query(
      `SELECT c.kode, s.pertemuan_ke, s.tanggal::text AS tanggal, a.status, a.via
       FROM attendances a JOIN sessions s ON s.id = a.session_id JOIN courses c ON c.id = s.course_id
       WHERE a.student_id = $1 ORDER BY s.tanggal DESC, s.pertemuan_ke DESC LIMIT 100`,
      [sid],
    );
    return json({
      mahasiswa: st.rows[0],
      ambang: AMBANG,
      matkul: per.rows.map((r) => ({ ...r, persen: persen(r.hadir, r.total), berisiko: r.total > 0 && r.hadir * 100 < AMBANG * r.total })),
      riwayat: riwayat.rows,
    });
  }

  // ---------- Ringkasan sistem untuk dashboard admin ----------
  if (action === 'overview') {
    if (user.role !== 'admin') throw new HttpError(403, 'Khusus admin');
    const cte = `
      WITH counted AS (SELECT s.id, s.course_id FROM sessions s WHERE ${COUNTED}),
      tot AS (SELECT course_id, count(*)::int AS total FROM counted GROUP BY course_id),
      per AS (
        SELECT e.course_id, e.student_id, count(a.id) FILTER (WHERE a.status = 'Hadir')::int AS hadir
        FROM enrollments e
        LEFT JOIN attendances a ON a.student_id = e.student_id
          AND a.session_id IN (SELECT id FROM counted WHERE course_id = e.course_id)
        GROUP BY e.course_id, e.student_id)`;
    const [counts, rata, risiko, sync] = await Promise.all([
      db().query(`SELECT (SELECT count(*)::int FROM students) AS mahasiswa, (SELECT count(*)::int FROM courses) AS matkul,
                         (SELECT count(*)::int FROM sessions) AS sesi, (SELECT count(*)::int FROM attendances) AS absensi`),
      db().query(`${cte}
        SELECT c.kode, round(avg(per.hadir * 100.0 / tot.total), 1)::float AS rata_rata, count(*)::int AS peserta
        FROM per JOIN tot USING (course_id) JOIN courses c ON c.id = per.course_id
        GROUP BY c.kode ORDER BY c.kode`),
      db().query(`${cte}
        SELECT c.kode, st.nim, st.nama, per.hadir, tot.total, round(per.hadir * 100.0 / tot.total, 1)::float AS persen
        FROM per JOIN tot USING (course_id) JOIN courses c ON c.id = per.course_id JOIN students st ON st.id = per.student_id
        WHERE per.hadir * 100 < ${AMBANG} * tot.total ORDER BY persen, c.kode, st.nim LIMIT 20`),
      db().query('SELECT status, count(*)::int AS n FROM sync_queue GROUP BY status'),
    ]);
    const syncTotal = { pending: 0, synced: 0, failed: 0 } as Record<string, number>;
    for (const r of sync.rows) syncTotal[r.status] = r.n;
    return json({ total: counts.rows[0], ambang: AMBANG, per_matkul: rata.rows, berisiko: risiko.rows, sync: syncTotal });
  }

  throw new HttpError(404, 'Laporan tidak dikenal');
});

export const config: Config = { path: ['/api/reports/course', '/api/reports/me', '/api/reports/overview'] };
