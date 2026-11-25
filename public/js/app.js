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
      flash('Sesi kamu berakhir. Silakan masuk lagi.', 'bad');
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
      <a class="brand" href="/">absensi</a>
      <nav class="nav">${links}</nav>
      <div class="who"><span class="name">${esc(user.nama)}</span><span class="badge accent">${ROLE_LABEL[user.role]}</span>
        <button class="btn btn-sm" id="logout" type="button">Keluar</button></div>
    </div>`;
  document.body.prepend(header);
  header.querySelector('#logout').onclick = async () => {
    if (!(await confirmDialog('Kamu perlu masuk lagi untuk memakai aplikasi ini.', { title: 'Yakin keluar?', ok: 'Ya, keluar', cancel: 'Tetap di sini' }))) return;
    setToken(null); flash('Kamu sudah keluar. Sampai jumpa!', 'ok');
    document.body.classList.add('leaving'); setTimeout(() => { location.href = '/'; }, 260);
  };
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
  const el = document.createElement('div');
  el.className = 'toast ' + kind;
  el.setAttribute('role', kind === 'bad' ? 'alert' : 'status');
  el.innerHTML = `<span class="ti">${kind === 'ok' ? '&#10003;' : kind === 'bad' ? '!' : 'i'}</span><span class="tm"></span>`;
  el.querySelector('.tm').textContent = message;
  const close = () => { if (el.classList.contains('leaving')) return; el.classList.add('leaving'); setTimeout(() => el.remove(), 260); };
  el.onclick = close;
  box.append(el);
  setTimeout(close, kind === 'bad' ? 6000 : 3500);
}

// Jalankan aksi tombol: nonaktifkan selama berjalan, tampilkan error sebagai toast.
export async function act(btn, fn) {
  if (btn) { btn.disabled = true; btn.classList.add('loading'); }
  try { return await fn(); }
  catch (e) { toast(e.message, 'bad'); }
  finally { if (btn) { btn.disabled = false; btn.classList.remove('loading'); } }
}

// Konfirmasi dulu (dialog beranimasi), baru jalankan aksi dengan spinner di tombol
export async function confirmAct(btn, message, opts, fn) {
  if (await confirmDialog(message, opts)) return act(btn, fn);
}

// Pesan singkat yang tetap tampil setelah pindah halaman (mis. setelah masuk/keluar)
export function flash(message, kind = '') { try { sessionStorage.setItem('flash', JSON.stringify({ message, kind })); } catch { /* diabaikan */ } }
export function showFlash() {
  try {
    const f = JSON.parse(sessionStorage.getItem('flash') || 'null'); sessionStorage.removeItem('flash');
    if (f) toast(f.message, f.kind);
  } catch { /* diabaikan */ }
}
setTimeout(showFlash, 350);

// ---------- Modal & dialog (muncul/hilang dengan animasi) ----------
const anyModalOpen = () => document.querySelector('.modal:not([hidden])');
export function showModal(el) { el.classList.remove('closing'); el.hidden = false; document.body.classList.add('modal-open'); }
export function hideModal(el) {
  if (el.hidden || el.classList.contains('closing')) return;
  el.classList.add('closing');
  setTimeout(() => { el.hidden = true; el.classList.remove('closing'); if (!anyModalOpen()) document.body.classList.remove('modal-open'); }, 200);
}

function openDynamicModal(html, role) {
  const m = document.createElement('div');
  m.className = 'modal'; m.setAttribute('role', role); m.setAttribute('aria-modal', 'true');
  m.innerHTML = html; document.body.append(m); document.body.classList.add('modal-open');
  const close = () => {
    document.removeEventListener('keydown', onKey);
    m.classList.add('closing');
    setTimeout(() => { m.remove(); if (!anyModalOpen()) document.body.classList.remove('modal-open'); }, 200);
  };
  const onKey = (e) => { if (e.key === 'Escape') (m.querySelector('[data-x="0"]') || { click: close }).click(); };
  document.addEventListener('keydown', onKey);
  return { m, close };
}

// Pengganti confirm(): mengembalikan Promise<boolean>
export function confirmDialog(message, { title = 'Konfirmasi', ok = 'Ya, lanjutkan', cancel = 'Batal', danger = false } = {}) {
  return new Promise((resolve) => {
    const { m, close } = openDynamicModal(`<div class="modal-card small">
        <div class="dlg-icon ${danger ? 'bad' : ''}">${danger ? '!' : '?'}</div><h2></h2><p class="muted"></p>
        <div class="dlg-actions"><button type="button" class="btn" data-x="0"></button>
          <button type="button" class="btn ${danger ? 'btn-danger-solid' : 'btn-primary'}" data-x="1"></button></div></div>`, 'alertdialog');
    m.querySelector('h2').textContent = title; m.querySelector('p').textContent = message;
    const [no, yes] = m.querySelectorAll('button'); no.textContent = cancel; yes.textContent = ok;
    const answer = (v) => { close(); resolve(v); };
    no.onclick = () => answer(false); yes.onclick = () => answer(true);
    m.addEventListener('click', (e) => { if (e.target === m) answer(false); });
    yes.focus();
  });
}

// Dialog formulir untuk "Ubah". Tetap terbuka dan menampilkan galat bila penyimpanan gagal.
// fields: [{ name, label, type, value, required, minlength, hint, options: [{ value, label }] }]
// onSubmit(values) harus melempar Error bila gagal. Mengembalikan true bila tersimpan, false bila dibatalkan.
export function formDialog({ title, fields, submit = 'Simpan', note = '', onSubmit }) {
  return new Promise((resolve) => {
    const { m, close } = openDynamicModal(`<div class="modal-card small form">
        <h2></h2><p class="muted note" hidden></p>
        <form class="dlg-form"><div class="dlg-fields"></div>
          <p class="alert bad" data-err hidden role="alert"></p>
          <div class="dlg-actions"><button type="button" class="btn" data-x="0">Batal</button>
            <button class="btn btn-primary" data-ok></button></div></form></div>`, 'dialog');
    m.querySelector('h2').textContent = title;
    if (note) { const n = m.querySelector('.note'); n.textContent = note; n.hidden = false; }
    m.querySelector('[data-ok]').textContent = submit;
    const box = m.querySelector('.dlg-fields');
    fields.forEach((f, i) => {
      const wrap = document.createElement('div'); wrap.className = 'field';
      const label = document.createElement('label'); label.textContent = f.label; label.htmlFor = 'ff-' + f.name;
      const input = document.createElement(f.options ? 'select' : 'input');
      input.id = 'ff-' + f.name; input.name = f.name;
      if (f.options) {
        f.options.forEach((o) => { const op = document.createElement('option'); op.value = o.value; op.textContent = o.label; input.append(op); });
      } else {
        input.type = f.type || 'text';
        if (f.minlength) input.minLength = f.minlength;
        input.autocomplete = input.type === 'password' ? 'new-password' : 'off';
      }
      input.value = f.value ?? '';
      if (f.required) input.required = true;
      wrap.append(label, input);
      if (f.hint) { const h = document.createElement('div'); h.className = 'hint'; h.textContent = f.hint; wrap.append(h); }
      box.append(wrap);
      if (i === 0) setTimeout(() => input.focus(), 50);
    });
    const form = m.querySelector('form'), err = m.querySelector('[data-err]'), ok = m.querySelector('[data-ok]');
    const cancel = () => { close(); resolve(false); };
    m.querySelector('[data-x="0"]').onclick = cancel;
    m.addEventListener('click', (e) => { if (e.target === m) cancel(); });
    form.onsubmit = async (e) => {
      e.preventDefault();
      err.hidden = true; ok.disabled = true; ok.classList.add('loading');
      try { await onSubmit(Object.fromEntries(new FormData(form))); close(); resolve(true); }
      catch (ex) { err.textContent = ex.message; err.hidden = false; }
      finally { ok.disabled = false; ok.classList.remove('loading'); }
    };
  });
}

// Popup sukses (centang beranimasi + confetti)
export function successDialog({ title, text, href, hrefText }) {
  const colors = ['#e48cbc', '#f6e89b', '#8e9fd2', '#3fbf86', '#1e3a8f'];
  const confetti = Array.from({ length: 18 }, (_, i) =>
    `<i style="--x:${Math.round((Math.random() - .5) * 360)}px;--y:${Math.round(-60 - Math.random() * 120)}px;--r:${Math.round(Math.random() * 540)}deg;--d:${(Math.random() * .25).toFixed(2)}s;background:${colors[i % colors.length]}"></i>`).join('');
  const { m, close } = openDynamicModal(`<div class="modal-card small ok-card">
      <div class="confetti" aria-hidden="true">${confetti}</div>
      <div class="ok-circle"><svg viewBox="0 0 52 52" aria-hidden="true"><path d="M14 27l8 8 16-17"/></svg></div>
      <h2></h2><p class="muted"></p>
      <div class="dlg-actions">${href ? '<a class="btn" data-link></a>' : ''}<button type="button" class="btn btn-primary" data-x="0">Selesai</button></div></div>`, 'dialog');
  m.querySelector('h2').textContent = title; m.querySelector('p').textContent = text;
  if (href) { const a = m.querySelector('[data-link]'); a.href = href; a.textContent = hrefText || 'Lihat'; }
  m.querySelector('[data-x="0"]').onclick = close;
  m.addEventListener('click', (e) => { if (e.target === m) close(); });
  m.querySelector('.btn-primary').focus();
}

// Popup gagal (silang beranimasi + getar)
export function errorDialog({ title, text }) {
  const { m, close } = openDynamicModal(`<div class="modal-card small err-card">
      <div class="err-circle"><svg viewBox="0 0 52 52" aria-hidden="true"><path d="M17 17l18 18M35 17L17 35"/></svg></div>
      <h2></h2><p class="muted"></p>
      <div class="dlg-actions"><button type="button" class="btn btn-primary" data-x="0">Mengerti</button></div></div>`, 'alertdialog');
  m.querySelector('h2').textContent = title; m.querySelector('p').textContent = text;
  m.querySelector('[data-x="0"]').onclick = close;
  m.addEventListener('click', (e) => { if (e.target === m) close(); });
  m.querySelector('.btn-primary').focus();
}

// Hitung naik pada angka di kartu statistik (.stat .n)
export function animateNumbers(root = document) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  root.querySelectorAll('.stat .n').forEach((el) => {
    const m = el.textContent.trim().match(/^(\d+(?:[.,]\d+)?)(%?)$/); if (!m) return;
    const end = parseFloat(m[1].replace(',', '.')); if (!end) return;
    const dec = (m[1].split(/[.,]/)[1] || '').length, t0 = performance.now(), dur = 800;
    const step = (t) => {
      const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      el.textContent = (end * e).toFixed(dec) + m[2];
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}

// ---------- Latar bergerak: awan, burung, bunga (dipecah dari desain Figma) ----------
const SCENES = {"login":[{"n":"cloud-1","x":-77,"y":483,"w":618,"h":170,"t":"cloud"},{"n":"cloud-2","x":927,"y":445,"w":601,"h":198,"t":"cloud"},{"n":"cloud-3","x":346,"y":514,"w":741,"h":149,"t":"cloud"},{"n":"cloud-4","x":-83,"y":691,"w":249,"h":141,"t":"cloud"},{"n":"cloud-5","x":1317,"y":521,"w":214,"h":138,"t":"cloud"},{"n":"bird-l1","x":1056.6,"y":84.8,"w":110.9,"h":78.0,"t":"bird"},{"n":"bird-l2","x":1206.7,"y":175.2,"w":89.9,"h":63.6,"t":"bird"},{"n":"bird-l3","x":1026.2,"y":295.1,"w":70.1,"h":50.0,"t":"bird"}],"page":[{"n":"bird-p1","x":1076.6,"y":94.8,"w":110.9,"h":78.0,"t":"bird"},{"n":"bird-p2","x":1212.8,"y":171.4,"w":87.6,"h":62.0,"t":"bird"},{"n":"bird-p3","x":213.4,"y":152.2,"w":75.9,"h":54.0,"t":"bird"},{"n":"flower-1","x":1338,"y":527,"w":64,"h":63,"t":"flower"},{"n":"flower-2","x":37,"y":614,"w":50,"h":49,"t":"flower"},{"n":"flower-3","x":1372,"y":819,"w":40,"h":40,"t":"flower"},{"n":"flower-4","x":312,"y":282,"w":36,"h":34,"t":"flower"},{"n":"flower-5","x":1045,"y":275,"w":30,"h":29,"t":"flower"}]};
let fitScene = null;
export function mountScene(kind = 'page') {
  document.querySelector('.scene-wrap')?.remove();
  if (fitScene) { removeEventListener('resize', fitScene); fitScene = null; }
  const wrap = document.createElement('div');
  wrap.className = 'scene-wrap scene-' + kind; wrap.setAttribute('aria-hidden', 'true');
  const base = { cloud: 22, bird: 6, flower: 3.4 }, span = { cloud: 12, bird: 4, flower: 2.2 };
  const items = SCENES[kind], still = items.filter((a) => a.t !== 'bird'), birds = items.filter((a) => a.t === 'bird');
  // Burung terbang melintasi layar penuh (kiri -> kanan), tiap burung beda kecepatan, tinggi, dan titik awal
  const flight = [{ dur: 26, delay: -4 }, { dur: 34, delay: -19 }, { dur: 42, delay: -31 }];
  wrap.innerHTML = '<div class="scene">' + still.map((a, i) =>
    `<img class="sc ${a.t}" src="/img/scene/${a.n}.svg" alt="" style="left:${a.x}px;top:${a.y}px;width:${a.w}px;height:${a.h}px;--dur:${(base[a.t] + (i * 1.7) % span[a.t]).toFixed(1)}s;--delay:-${((i * 3.1) % 9).toFixed(1)}s">`).join('') + '</div>' +
    '<div class="birds">' + birds.map((a, i) => {
      const f = flight[i % flight.length];
      return `<span class="bird-x" style="--x:${a.x};--y:${a.y};--w:${a.w};--dur:${f.dur}s;--delay:${f.delay}s"><img class="bird-y" src="/img/scene/${a.n}.svg" alt="" style="--bob:${(5 + i * 1.3).toFixed(1)}s;--bd:-${i * 2}s"></span>`;
    }).join('') + '</div>';
  document.body.prepend(wrap);
  if (kind === 'login') {
    fitScene = () => wrap.style.setProperty('--s', Math.max(innerWidth / 1440, innerHeight / 960).toFixed(4));
    fitScene(); addEventListener('resize', fitScene);
  }
}
// Halaman selain beranda/login langsung memakai latar standar
if (!/^\/(index\.html)?$/.test(location.pathname)) mountScene('page');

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
