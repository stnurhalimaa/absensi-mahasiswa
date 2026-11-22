// Modul bersama semua halaman: klien API, penjaga login, navigasi, toast, helper tampilan.
// Halaman cukup `import { ... } from '/js/app.js'`; logika tampilan tiap halaman ada di halaman itu.

const TOKEN_KEY = 'token';

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function token() {
  try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
}
export function setToken(t) {
  try { t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY); } catch { /* storage diblokir */ }
}

// Panggil API. Melempar Error(pesan dari server) jika gagal.
// Sesi habis (401) membersihkan token dan mengarahkan ke login, kecuali pada panggilan login itu sendiri.
export async function api(path, { method = 'GET', body, auth = true, raw = false } = {}) {
  const t = auth ? token() : null;
  const res = await fetch('/api' + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(t && { Authorization: 'Bearer ' + t }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (raw && res.ok) return res;
  let data = {};
  try { data = await res.json(); } catch { /* bukan JSON */ }
  if (!res.ok) {
    if (res.status === 401 && t) {
      setToken(null);
      if (location.pathname !== '/') location.href = '/?next=' + encodeURIComponent(location.pathname + location.search);
    }
    throw new Error(data.error || `Permintaan gagal (${res.status})`);
  }
  return data;
}

const NAV = {
  admin: [['/dashboard.html', 'Dashboard'], ['/admin.html', 'Data Master'], ['/laporan.html', 'Laporan'], ['/sync.html', 'Sinkronisasi']],
  dosen: [['/dosen.html', 'Sesi & Absensi'], ['/laporan.html', 'Laporan']],
  mahasiswa: [['/absen.html', 'Absen'], ['/riwayat.html', 'Riwayat']],
};
const ROLE_LABEL = { admin: 'Admin', dosen: 'Dosen', mahasiswa: 'Mahasiswa' };
export const menuFor = (role) => NAV[role] ?? [];

// Pasang topbar (brand, menu sesuai peran, nama, logout)
export function mountShell(user) {
  document.querySelector('.topbar')?.remove();
  const links = menuFor(user.role)
    .map(([href, label]) => `<a href="${href}" class="${location.pathname === href ? 'active' : ''}">${label}</a>`)
    .join('');
  const header = document.createElement('header');
  header.className = 'topbar';
  header.innerHTML = `<div class="topbar-in">
      <a class="brand" href="/"><span class="brand-dot">A</span>Absensi</a>
      <nav class="nav">${links}</nav>
      <div class="who"><span class="name">${esc(user.nama)}</span><span class="badge accent">${ROLE_LABEL[user.role]}</span>
        <button class="btn btn-sm" id="logout" type="button">Keluar</button></div>
    </div>`;
  document.body.prepend(header);
  header.querySelector('#logout').onclick = () => { setToken(null); location.href = '/'; };
}

// Wajib login (dan peran yang sesuai). Mengembalikan data user, atau mengarahkan pergi.
export async function guard(roles) {
  let user;
  try {
    user = (await api('/auth/me')).user;
  } catch {
    location.href = '/?next=' + encodeURIComponent(location.pathname + location.search);
    return new Promise(() => {});
  }
  if (roles && !roles.includes(user.role)) {
    location.href = '/';
    return new Promise(() => {});
  }
  mountShell(user);
  return user;
}

export function toast(message, kind = '') {
  let box = document.getElementById('toasts');
  if (!box) { box = Object.assign(document.createElement('div'), { id: 'toasts' }); document.body.append(box); }
  const el = Object.assign(document.createElement('div'), { className: 'toast ' + kind, textContent: message });
  box.append(el);
  setTimeout(() => el.remove(), kind === 'bad' ? 6000 : 3500);
}

// Jalankan aksi tombol: nonaktifkan selama berjalan, tampilkan error sebagai toast.
export async function act(btn, fn) {
  if (btn) btn.disabled = true;
  try { return await fn(); }
  catch (e) { toast(e.message, 'bad'); }
  finally { if (btn) btn.disabled = false; }
}

const STATUS_KIND = { Hadir: 'ok', Izin: 'info', Sakit: 'warn', Alpha: 'bad', synced: 'ok', pending: 'warn', failed: 'bad', open: 'ok', closed: '' };
export const badge = (text, kind) => `<span class="badge ${kind ?? STATUS_KIND[text] ?? ''}">${esc(text)}</span>`;

export function percentBar(persen, berisiko) {
  if (persen === null || persen === undefined) return '<span class="muted">-</span>';
  return `<div class="pct"><b>${persen}%</b><div class="bar ${berisiko ? 'bad' : 'ok'}" style="flex:1"><i style="width:${Math.min(persen, 100)}%"></i></div></div>`;
}

export const fmtTime = (t) => (t ? new Date(t).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '-');
export const cssVar = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

// Chart.js dimuat lewat <script> klasik di halaman; selaraskan warnanya dengan tema
export function chartTheme() {
  if (!window.Chart) return;
  window.Chart.defaults.color = cssVar('--muted');
  window.Chart.defaults.borderColor = cssVar('--border');
  window.Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;
  window.Chart.defaults.maintainAspectRatio = false;
}
