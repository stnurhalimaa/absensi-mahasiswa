import { google, type sheets_v4 } from 'googleapis';

export const HEADER = ['ID', 'Tanggal', 'Pertemuan', 'NIM', 'Nama', 'Status', 'Via', 'Waktu Catat'];
export type SheetRow = (string | number)[]; // kolom pertama = attendance_id (kunci idempotensi)

function client(): { sheets: sheets_v4.Sheets; spreadsheetId: string } {
  const email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
  const key = process.env.GOOGLE_PRIVATE_KEY;
  const spreadsheetId = process.env.GOOGLE_SPREADSHEET_ID;
  if (!email || !key || !spreadsheetId) throw new Error('Konfigurasi Google (email/key/spreadsheet id) belum lengkap');
  const auth = new google.auth.JWT({
    email,
    key: key.replace(/\\n/g, '\n'),
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });
  return { sheets: google.sheets({ version: 'v4', auth }), spreadsheetId };
}

// Nama tab: tidak boleh mengandung []*?/\: dan maksimal 100 karakter
export function tabName(kode: string): string {
  return kode.replace(/[[\]*?/\\:]/g, '-').slice(0, 100) || 'Tanpa Nama';
}

const quote = (tab: string) => `'${tab.replace(/'/g, "''")}'`;

// Upsert baris ke tab: baris yang ID-nya sudah ada di-UPDATE, sisanya di-APPEND.
// Jadi mengirim job yang sama dua kali tidak membuat duplikat (idempoten).
export async function upsertRows(tab: string, rows: SheetRow[]): Promise<void> {
  if (!rows.length) return;
  const { sheets, spreadsheetId } = client();
  const q = quote(tab);

  // 1) Pastikan tab ada
  const meta = await sheets.spreadsheets.get({ spreadsheetId, fields: 'sheets.properties.title' });
  const exists = meta.data.sheets?.some((s) => s.properties?.title === tab);
  if (!exists) {
    await sheets.spreadsheets.batchUpdate({
      spreadsheetId,
      requestBody: { requests: [{ addSheet: { properties: { title: tab } } }] },
    });
  }

  // 2) Baca kolom ID untuk memetakan attendance_id -> nomor baris
  const col = await sheets.spreadsheets.values.get({ spreadsheetId, range: `${q}!A:A` });
  const ids = col.data.values ?? [];
  if (!ids.length || ids[0][0] !== 'ID') {
    await sheets.spreadsheets.values.update({
      spreadsheetId,
      range: `${q}!A1:H1`,
      valueInputOption: 'RAW',
      requestBody: { values: [HEADER] },
    });
    if (!ids.length) ids.push(['ID']);
  }
  const rowOf = new Map<string, number>();
  ids.forEach((r, i) => {
    if (i > 0 && r[0] !== undefined) rowOf.set(String(r[0]), i + 1);
  });

  // 3) Pisahkan: update baris lama, append baris baru
  const updates: sheets_v4.Schema$ValueRange[] = [];
  const appends: SheetRow[] = [];
  for (const row of rows) {
    const n = rowOf.get(String(row[0]));
    if (n) updates.push({ range: `${q}!A${n}:H${n}`, values: [row] });
    else appends.push(row);
  }
  // RAW: isi sel tidak diinterpretasi sebagai rumus (mencegah formula injection dari nama)
  if (updates.length) {
    await sheets.spreadsheets.values.batchUpdate({
      spreadsheetId,
      requestBody: { valueInputOption: 'RAW', data: updates },
    });
  }
  if (appends.length) {
    await sheets.spreadsheets.values.append({
      spreadsheetId,
      range: `${q}!A:H`,
      valueInputOption: 'RAW',
      insertDataOption: 'INSERT_ROWS',
      requestBody: { values: appends },
    });
  }
}
