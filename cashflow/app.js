/* Cash Flow · Egresos
 * Todo se guarda en el navegador (localStorage). No hay servidor.
 */
(function () {
  'use strict';

  const STORAGE_KEY = 'cashflow-egresos-v1';
  const EXTRA_CAT = 'Imprevistos';
  const CRITICAL_DAYS = 5; // a partir del 5º día arrastrado pasa a rojo
  const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const DOW = ['Lu', 'Ma', 'Mi', 'Ju', 'Vi', 'Sá', 'Do'];

  // ---------- Estado ----------
  const now = new Date();
  let state = load() || emptyState();
  let ui = { tab: 'day', day: null, search: '', catFilter: '', openCats: {}, dayOpen: null };
  ui.day = defaultDay();

  function emptyState() {
    return { version: 1, year: now.getFullYear(), month: now.getMonth(), categories: [], expenses: [], reserves: [], importedTotal: 0, importedFile: '' };
  }
  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }
  function saveLocal() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); return true; } catch (e) { return false; }
  }
  function save() {
    raCache = null;
    const ok = saveLocal();
    if (server.on) { markPending(); server.dirty = true; flushServer(); }
    else if (cloud.ref) { cloud.dirty = true; flushCloud(); }
    else if (!ok && !cloud.warned) { cloud.warned = true; toast('No se pudo guardar en este navegador: los cambios se pierden al cerrar.'); }
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const clone = (o) => JSON.parse(JSON.stringify(o));
  function setSync(mode, extra) {
    const el = document.getElementById('syncState');
    if (!el) return;
    const txt = { cloud: '● Guardado en la nube', saving: '● Guardando…', local: 'Guardado solo en este navegador', error: '⚠ No se pudo guardar en la nube', wait: 'Conectando…' };
    el.textContent = (txt[mode] || '') + (extra ? ' · ' + extra : '');
    el.dataset.mode = mode;
  }

  // ---------- Combinar cambios de varios usuarios ----------
  const META_KEYS = ['year', 'month', 'categories', 'importedTotal', 'importedFile'];
  const EXP_FIELDS = ['name', 'category', 'amount', 'originalAmount', 'dueDay', 'note', 'extra', 'autoDebit'];
  /** Qué cambió en este navegador respecto de la última versión del servidor. */
  function diffState(base, cur) {
    base = base || emptyState();
    const d = { meta: {}, added: [], removed: [], changed: [] };
    META_KEYS.forEach((k) => { if (JSON.stringify(base[k]) !== JSON.stringify(cur[k])) d.meta[k] = clone(cur[k]); });
    const bmap = new Map(base.expenses.map((e) => [e.id, e]));
    const cids = new Set(cur.expenses.map((e) => e.id));
    base.expenses.forEach((e) => { if (!cids.has(e.id)) d.removed.push(e.id); });
    cur.expenses.forEach((e) => {
      const b = bmap.get(e.id);
      if (!b) { d.added.push(clone(e)); return; }
      if (JSON.stringify(b) === JSON.stringify(e)) return;
      const fields = {};
      EXP_FIELDS.forEach((k) => { if (JSON.stringify(b[k]) !== JSON.stringify(e[k])) fields[k] = e[k]; });
      const bp = new Set(b.payments.map((p) => p.id)), cp = new Set(e.payments.map((p) => p.id));
      d.changed.push({ id: e.id, fields, payAdd: e.payments.filter((p) => !bp.has(p.id)), payDel: b.payments.filter((p) => !cp.has(p.id)).map((p) => p.id) });
    });
    const br = new Set((base.reserves || []).map((r) => r.id)), cr = new Set((cur.reserves || []).map((r) => r.id));
    d.resAdd = (cur.reserves || []).filter((r) => !br.has(r.id)).map(clone);
    d.resDel = (base.reserves || []).filter((r) => !cr.has(r.id)).map((r) => r.id);
    return d;
  }
  /** Aplica esos cambios sobre la versión más nueva del servidor. */
  function applyDiff(remote, d) {
    const s = clone(remote || emptyState());
    Object.assign(s, d.meta);
    const removed = new Set(d.removed);
    s.expenses = s.expenses.filter((e) => !removed.has(e.id));
    d.changed.forEach((c) => {
      const e = s.expenses.find((x) => x.id === c.id);
      if (!e) return; // otro usuario lo eliminó
      Object.assign(e, c.fields);
      const del = new Set(c.payDel);
      e.payments = e.payments.filter((p) => !del.has(p.id));
      c.payAdd.forEach((p) => { if (!e.payments.some((q) => q.id === p.id)) e.payments.push(p); });
    });
    d.added.forEach((e) => { if (!s.expenses.some((x) => x.id === e.id)) s.expenses.push(e); });
    const rdel = new Set(d.resDel || []);
    s.reserves = (s.reserves || []).filter((r) => !rdel.has(r.id));
    (d.resAdd || []).forEach((r) => { if (!s.reserves.some((q) => q.id === r.id)) s.reserves.push(r); });
    return s;
  }

  // ---------- Modo compartido (Vercel: /api con usuario y contraseña) ----------
  const TOKEN_KEY = 'cashflow-token';
  // Cambios hechos acá que el servidor todavía no confirmó (sobreviven a recargar la página).
  const PENDING_KEY = 'cashflow-pendiente';
  function markPending() { try { if (localStorage.getItem(PENDING_KEY) == null) localStorage.setItem(PENDING_KEY, JSON.stringify(server.base)); } catch (e) { /* nada */ } }
  function clearPending() { try { localStorage.removeItem(PENDING_KEY); } catch (e) { /* nada */ } }
  function readPending() { try { const v = localStorage.getItem(PENDING_KEY); return v == null ? undefined : JSON.parse(v); } catch (e) { return undefined; } }
  const server = { on: false, token: null, etag: null, base: null, writing: false, dirty: false, retryT: null };
  try { server.token = localStorage.getItem(TOKEN_KEY); } catch (e) { /* sin almacenamiento */ }

  async function api(method, path, body) {
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctrl && setTimeout(() => ctrl.abort(), 20000);
    let res;
    try {
      res = await fetch('api/' + path, {
        method,
        headers: Object.assign({ 'content-type': 'application/json' }, server.token ? { authorization: 'Bearer ' + server.token } : {}),
        body: body ? JSON.stringify(body) : undefined,
        cache: 'no-store',
        signal: ctrl ? ctrl.signal : undefined,
      });
    } finally { clearTimeout(timer); }
    let data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    return { status: res.status, data };
  }

  function showLogin(msg) {
    const box = $('#login');
    box.classList.remove('hidden');
    box.querySelector('.err').textContent = msg || '';
    setTimeout(() => box.querySelector('[name=password]').focus(), 30);
  }

  function adoptRemote(remoteState, etag, first) {
    server.etag = etag;
    server.base = remoteState ? clone(remoteState) : null;
    if (remoteState && JSON.stringify(remoteState) !== JSON.stringify(state)) {
      state = clone(remoteState); raCache = null;
      saveLocal();
      if (first) ui.day = defaultDay();
      render();
    }
  }

  async function pullServer(first) {
    if (!server.token) { showLogin(); return; }
    if (server.writing || server.dirty) return;
    let r;
    try { r = await api('GET', 'state'); } catch (e) { setSync('error', 'sin conexión'); return; }
    if (r.status === 401) { server.token = null; showLogin('Tu sesión venció. Ingresá de nuevo.'); return; }
    if (r.status !== 200 || !r.data) { setSync('error'); return; }
    if (server.writing || server.dirty) return;
    const pending = first ? readPending() : undefined;
    if (pending !== undefined) {
      // Había cambios sin guardar de antes de recargar: los combino con lo del servidor y los subo.
      const mine = diffState(pending, state);
      state = applyDiff(r.data.state, mine);
      server.base = r.data.state ? clone(r.data.state) : null;
      server.etag = r.data.state ? r.data.etag : null;
      saveLocal(); ui.day = defaultDay(); render();
      maintain(); server.dirty = true; flushServer();
      return;
    }
    if (r.data.state) {
      if (first || r.data.etag !== server.etag) adoptRemote(r.data.state, r.data.etag, first);
    } else {
      server.etag = null; server.base = null;
      if (first && state.expenses.length) { maintain(); save(); render(); return; } // servidor vacío: subo lo que hay acá
    }
    setSync('cloud');
    if (maintain()) { save(); render(); }
  }

  async function flushServer() {
    if (server.writing || !server.token) return;
    server.writing = true;
    clearTimeout(server.retryT);
    setSync('saving');
    let tries = 0;
    while (server.dirty && tries < 6) {
      server.dirty = false;
      tries++;
      const sending = clone(state);
      let r;
      try { r = await api('PUT', 'state', { state: sending, etag: server.etag }); } catch (e) { r = { status: 0 }; }
      if (r.status === 200) {
        server.etag = r.data.etag;
        server.base = sending;
      } else if (r.status === 409 && r.data) {
        // Otro usuario guardó antes: combino mis cambios sobre su versión y reintento.
        const mine = diffState(server.base, state);
        state = applyDiff(r.data.state, mine);
        server.base = r.data.state ? clone(r.data.state) : null;
        server.etag = r.data.etag;
        saveLocal();
        render();
        server.dirty = true;
      } else if (r.status === 401) {
        server.dirty = true; server.writing = false; server.token = null;
        showLogin('Tu sesión venció. Ingresá de nuevo para guardar los cambios.');
        return;
      } else {
        server.dirty = true; server.writing = false;
        setSync('error', 'reintentando…');
        server.retryT = setTimeout(flushServer, 5000);
        return;
      }
    }
    server.writing = false;
    if (server.dirty) {
      // No se pudo confirmar: no digo "guardado" y sigo intentando.
      setSync('error', 'reintentando…');
      server.retryT = setTimeout(flushServer, 5000);
      return;
    }
    clearPending();
    setSync('cloud');
  }

  async function doLogin(form) {
    const fd = new FormData(form);
    const btn = form.querySelector('button[type=submit]');
    btn.disabled = true;
    let r;
    try { r = await api('POST', 'login', { password: fd.get('password') }); } catch (e) { r = { status: 0 }; }
    btn.disabled = false;
    if (r.status !== 200 || !r.data || !r.data.token) {
      $('#login .err').textContent = (r.data && r.data.error) || 'No se pudo conectar. Probá de nuevo.';
      return;
    }
    server.token = r.data.token;
    try { localStorage.setItem(TOKEN_KEY, server.token); } catch (e) { /* sin almacenamiento */ }
    form.reset();
    $('#login').classList.add('hidden');
    lastViewKey = null; render();
    if (server.dirty) { await pullServer(false); flushServer(); } else await pullServer(true);
    toast('Bienvenido');
  }

  function logout() {
    try { localStorage.removeItem(TOKEN_KEY); localStorage.removeItem(STORAGE_KEY); localStorage.removeItem(PENDING_KEY); } catch (e) { /* nada */ }
    server.token = null; server.etag = null; server.base = null;
    state = emptyState();
    closeModal();
    render();
    showLogin();
  }

  // ---------- Guardado en la nube (página publicada en Claude) ----------
  const cloud = { ref: null, writing: false, dirty: false, warned: false };
  async function flushCloud() {
    if (cloud.writing) return;
    cloud.writing = true;
    setSync('saving');
    let retried = false;
    while (cloud.dirty) {
      cloud.dirty = false;
      try {
        await cloud.ref.set({ state: clone(state), savedAt: new Date().toISOString() });
        retried = false;
      } catch (e) {
        if (e && e.code === 'unavailable' && !retried) { retried = true; cloud.dirty = true; await sleep(1000 + Math.random() * 1000); continue; }
        cloud.writing = false; setSync('error');
        toast('No se pudo guardar en la nube. Los cambios quedan en este navegador.');
        return;
      }
    }
    cloud.writing = false;
    setSync('cloud');
  }
  async function initArtifactCloud() {
    setSync('wait');
    let db = null;
    try { db = await claude.use('db'); } catch (e) { db = null; }
    if (!db) { setSync('local'); return; }
    const ref = db.doc('cashflow/estado');
    const timer = setTimeout(() => setSync('error'), 10000);
    let first = true;
    ref.onSnapshot((snap) => {
      if (!snap.metadata.fromCache) clearTimeout(timer);
      const wasFirst = first; first = false;
      cloud.ref = ref;
      if (snap.metadata.hasPendingWrites || cloud.writing || cloud.dirty) return;
      const d = snap.exists ? snap.data() : null;
      if (d && d.state && Array.isArray(d.state.expenses)) {
        const incoming = JSON.stringify(d.state);
        if (incoming !== JSON.stringify(state)) {
          state = JSON.parse(incoming);
          saveLocal();
          if (wasFirst) ui.day = defaultDay();
          render();
        }
        if (!snap.metadata.fromCache) { setSync('cloud'); if (maintain()) { save(); render(); } }
      } else if (!snap.exists && !snap.metadata.fromCache && state.expenses.length) {
        save(); // la nube está vacía: subo lo que hay en este navegador
      } else if (!snap.metadata.fromCache) setSync('cloud');
    }, () => { clearTimeout(timer); cloud.ref = null; setSync('error'); });
  }

  async function initCloud() {
    if (window.claude && typeof claude.use === 'function') { initArtifactCloud(); return; }
    if (!/^https?:$/.test(location.protocol)) { setSync('local'); if (maintain()) { save(); render(); } return; }
    let r = null;
    for (let i = 0; ; i++) {
      try { r = await api('GET', 'login'); } catch (e) { r = null; }
      if (r && r.status === 200 && r.data && r.data.app === 'cashflow') break;
      if ((r && r.status === 404) || i >= 30) { setSync('local'); if (maintain()) { save(); render(); } return; } // no hay servidor
      setSync('error', 'sin conexión, reintentando…');
      await sleep(Math.min(10000, 2000 + i * 1000));
    }
    server.on = true;
    document.body.classList.add('shared');
    setSync('wait');
    await pullServer(true);
    // Trae los cambios de los otros usuarios cada 15 s y al volver a la pestaña.
    setInterval(() => { if (document.visibilityState === 'visible') pullServer(false); }, 15000);
    const resume = () => { if (server.dirty && !server.writing) flushServer(); else pullServer(false); };
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') resume(); });
    window.addEventListener('online', resume);
    window.addEventListener('pageshow', resume);
  }

  // ---------- Utilidades ----------
  const $ = (s, el = document) => el.querySelector(s);
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
  /** 1234567.5 → "1.234.567,5" (siempre con punto de miles, también en 1.000). */
  const groupDigits = (d) => d.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  function fmtNum(n, maxDec) {
    n = Number(n) || 0;
    const neg = n < 0;
    const f = Math.abs(n).toFixed(maxDec == null ? 2 : maxDec).split('.');
    const dec = (f[1] || '').replace(/0+$/, '');
    return (neg ? '-' : '') + groupDigits(f[0]) + (dec ? ',' + dec : '');
  }
  const money = (n) => { const r = round2(n); return (r < 0 ? '-$ ' : '$ ') + fmtNum(Math.abs(r)); };
  /** Texto de un campo de monto mientras se escribe: "1234567,5" → "1.234.567,5". */
  function fmtTyping(v) {
    let s = String(v || '').replace(/[^\d,]/g, '');
    const i = s.indexOf(',');
    let int = i >= 0 ? s.slice(0, i) : s;
    const dec = i >= 0 ? s.slice(i + 1).replace(/,/g, '').slice(0, 2) : null;
    int = int.replace(/^0+(?=\d)/, '');
    if (!int && dec != null) int = '0';
    return groupDigits(int) + (dec != null ? ',' + dec : '');
  }
  const amountInput = (n) => (n === '' || n == null ? '' : fmtNum(round2(n)));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const cap = (s) => {
    s = String(s || '').trim().replace(/\s+/g, ' ');
    if (s.length > 3 && s === s.toUpperCase() && /[A-ZÁÉÍÓÚÑ]/.test(s)) s = s.toLowerCase(); // "IMPUESTOS" → "Impuestos"
    return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
  };

  function daysInMonth() { return new Date(state.year, state.month + 1, 0).getDate(); }
  function isCurrentMonth() { return state.year === now.getFullYear() && state.month === now.getMonth(); }
  /** Día "hoy" dentro del mes configurado (0 si el mes aún no empezó). */
  function todayDay() {
    if (isCurrentMonth()) return now.getDate();
    const cfg = new Date(state.year, state.month, 1);
    return cfg < now ? daysInMonth() : 0;
  }
  function defaultDay() { return Math.max(1, Math.min(todayDay() || 1, daysInMonth())); }
  function dueOf(e) { return e.dueDay == null ? null : Math.min(e.dueDay, daysInMonth()); }
  function dateLabel(d) {
    const dt = new Date(state.year, state.month, d);
    return dt.toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long' });
  }

  /** Acepta números de Excel y textos tipo "$ 1.234.567,89" o "1234.5". */
  function parseAmount(v) {
    if (typeof v === 'number') return isFinite(v) ? v : NaN;
    let s = String(v == null ? '' : v).trim().replace(/[$\s]/g, '').replace(/ARS/i, '');
    if (!s) return NaN;
    const lc = s.lastIndexOf(','), ld = s.lastIndexOf('.');
    if (lc >= 0 && ld >= 0) {
      s = lc > ld ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
    } else if (lc >= 0) {
      s = /^-?\d{1,3}(,\d{3})+$/.test(s) ? s.replace(/,/g, '') : s.replace(',', '.');
    } else if (ld >= 0) {
      if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
    }
    const n = parseFloat(s);
    return isFinite(n) ? n : NaN;
  }

  /** Devuelve una lista de días (1..31) a partir de una celda: 11, "9 y 14", fecha, etc. */
  function parseDays(v) {
    if (v instanceof Date && !isNaN(v)) return [v.getDate()];
    if (typeof v === 'number') {
      if (v >= 1 && v <= 31) return [Math.round(v)];
      if (v > 31 && window.XLSX) { const d = XLSX.SSF.parse_date_code(v); if (d) return [d.d]; }
      return [];
    }
    const s = String(v == null ? '' : v).trim();
    if (!s) return [];
    if (/^\d{1,2}[\/\-.]\d{1,2}([\/\-.]\d{2,4})?$/.test(s)) return [parseInt(s, 10)]; // 15/12 o 15/12/2026
    return (s.match(/\d+/g) || []).map(Number).filter((n) => n >= 1 && n <= 31);
  }

  // ---------- Cálculos de pagos ----------
  const paidTotal = (e) => round2(e.payments.reduce((a, p) => a + p.amount, 0));
  const paidUntil = (e, d) => round2(e.payments.reduce((a, p) => a + (p.day <= d ? p.amount : 0), 0));
  const paidBefore = (e, d) => paidUntil(e, d - 1);
  const remaining = (e) => Math.max(0, round2(e.amount - paidTotal(e)));
  const isPaid = (e) => e.amount > 0 && paidTotal(e) >= e.amount - 0.005;

  /** ¿Aparece el gasto en la lista del día d? */
  function visibleOn(e, d) {
    const due = dueOf(e);
    if (due == null) return false;
    if (due === d) return true;
    if (e.autoDebit) return false;
    return due < d && paidBefore(e, d) < e.amount - 0.005;
  }

  /** Estado del gasto visto desde el día d. */
  function statusOn(e, d) {
    const due = dueOf(e);
    const through = paidUntil(e, d);
    const before = paidBefore(e, d);
    const overdue = due == null ? 0 : Math.max(0, d - due);
    let st;
    if (through >= e.amount - 0.005 && e.amount > 0) st = 'paid';
    else if (overdue >= CRITICAL_DAYS) st = 'critical';
    else if (overdue >= 1) st = 'priority';
    else if (through > 0) st = 'partial';
    else st = 'pending';
    return { st, overdue, through, before, today: round2(through - before), rest: Math.max(0, round2(e.amount - through)) };
  }

  /** Estado "global" (para categorías / tabla), mirado desde hoy. */
  function statusNow(e) {
    if (isPaid(e)) return 'paid';
    const t = todayDay();
    const due = dueOf(e);
    if (due != null && t > due) return t - due >= CRITICAL_DAYS ? 'critical' : 'priority';
    return paidTotal(e) > 0 ? 'partial' : 'pending';
  }

  /** Los cheques no son un gasto propio: los cobra el cliente cuando decide. */
  const isCheck = (e) => /^cheques?$/i.test(String(e.category || '').trim());
  const gastos = () => state.expenses.filter((e) => !isCheck(e));
  const cheques = () => state.expenses.filter(isCheck);

  // ---------- Reservas (plata que se va juntando para un gasto) ----------
  const reserveList = () => state.reserves || [];
  /**
   * Reparte lo reservado entre los gastos. Si la reserva es para un gasto puntual, va a ese;
   * si es para una categoría, se llena primero el que vence antes.
   */
  function reserveAlloc() {
    const alloc = new Map();
    const add = (id, v) => alloc.set(id, round2((alloc.get(id) || 0) + v));
    let loose = 0;
    reserveList().slice().sort((a, b) => a.day - b.day).forEach((r) => {
      let left = r.amount;
      if (r.expenseId) {
        if (state.expenses.some((e) => e.id === r.expenseId)) add(r.expenseId, left); else loose = round2(loose + left);
        return;
      }
      gastos().filter((e) => e.category === r.category).sort((a, b) => (dueOf(a) ?? 99) - (dueOf(b) ?? 99)).forEach((e) => {
        if (left <= 0.005) return;
        const take = Math.min(Math.max(0, round2(e.amount - (alloc.get(e.id) || 0))), left);
        if (take > 0) { add(e.id, take); left = round2(left - take); }
      });
      if (left > 0.005) loose = round2(loose + left);
    });
    return { alloc, loose };
  }
  let raCache = null;
  const ra = () => raCache || (raCache = reserveAlloc());
  const reservedFor = (e) => Math.min(e.amount, ra().alloc.get(e.id) || 0);
  /** Lo que falta juntar: lo reservado y lo pagado cubren el gasto (al pagar se usa la reserva). */
  const toCover = (e) => Math.max(0, round2(e.amount - Math.max(paidTotal(e), reservedFor(e))));
  const reservedTotal = () => round2(reserveList().reduce((a, r) => a + r.amount, 0));

  /**
   * Débito automático (ej. comisión bancaria, se debita el día 1): al llegar el día
   * se registra solo como pagado y no pasa a los días siguientes.
   * El id del pago es fijo por mes, así no se duplica si lo hacen dos personas a la vez.
   * Devuelve true si cambió algo.
   */
  function maintain() {
    let changed = false;
    const t = todayDay();
    state.expenses.forEach((e) => {
      if (e.autoDebit === undefined && /comisi[oó]n bancaria/i.test(e.name || '')) { e.autoDebit = true; changed = true; }
      const due = dueOf(e);
      if (!e.autoDebit || isCheck(e) || due == null || due > t || isPaid(e)) return;
      const pid = `auto-${e.id}-${state.year}-${state.month}`;
      if (e.payments.some((p) => p.id === pid)) return;
      e.payments.push({ id: pid, day: due, amount: remaining(e), auto: true });
      changed = true;
    });
    return changed;
  }

  const ST_LABEL = { paid: 'Pagado', partial: 'Pago parcial', priority: 'Prioritario', critical: 'Ultra prioritario', pending: 'Pendiente' };
  const ST_RANK = { critical: 0, priority: 1, partial: 2, pending: 3, paid: 4 };

  function allCategories(withChecks) {
    const set = [];
    const ok = (c) => c !== EXTRA_CAT && !set.includes(c) && (withChecks || !isCheck({ category: c }));
    state.categories.forEach((c) => { if (ok(c)) set.push(c); });
    state.expenses.forEach((e) => { if (ok(e.category)) set.push(e.category); });
    set.push(EXTRA_CAT);
    return set;
  }

  // ---------- Render ----------
  let lastViewKey = null;
  function render() {
    raCache = null;
    // Anima solo al cambiar de pestaña, de día o al llegar los datos; no en cada guardado.
    const viewKey = ui.tab + '|' + ui.day + '|' + ui.dayOpen + '|' + (state.expenses.length > 0);
    document.body.classList.toggle('anim', viewKey !== lastViewKey);
    lastViewKey = viewKey;
    $('#monthLabel').textContent = MONTHS[state.month] + ' ' + state.year;
    renderSummary();
    document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === ui.tab));
    ['day', 'categories', 'nodate', 'checks', 'reserves', 'payments', 'all'].forEach((v) => $('#view-' + v).classList.toggle('hidden', ui.tab !== v));
    const nd = gastos().filter((e) => e.dueDay == null && !isPaid(e)).length;
    const ch = cheques().filter((e) => !isPaid(e)).length;
    $('#tabNodate').textContent = nd ? ` (${nd})` : '';
    $('#tabChecks').textContent = ch ? ` (${ch})` : '';
    $('#tabReserves').textContent = reserveList().length ? ` (${shortMoney(reservedTotal())})` : '';
    if (ui.tab === 'day') { renderCalendar(); renderDayList(); }
    if (ui.tab === 'categories') renderCategories();
    if (ui.tab === 'nodate') renderNoDate();
    if (ui.tab === 'checks') renderChecks();
    if (ui.tab === 'reserves') renderReserves();
    if (ui.tab === 'payments') renderPayments();
    if (ui.tab === 'all') renderAll();
  }

  function renderSummary() {
    const list = gastos();
    const total = round2(list.reduce((a, e) => a + e.amount, 0));
    const paid = round2(list.reduce((a, e) => a + Math.min(paidTotal(e), e.amount), 0));
    const left = Math.max(0, round2(total - paid));
    const pct = total > 0 ? Math.min(100, (paid / total) * 100) : 0;
    const extras = round2(list.filter((e) => e.category === EXTRA_CAT).reduce((a, e) => a + e.amount, 0));
    const origLine = `Monto original del mes: <b>${money(total)}</b> <span class="hint">(sin cheques)</span>`;
    $('#summary').innerHTML = `
      <div class="stat main">
        <div class="label">Gasto general · restante</div>
        <div class="value">${money(left)}</div>
        <div class="sub">${origLine}</div>
        <div class="progress"><span style="width:${pct.toFixed(1)}%"></span></div>
        <div class="pct-line">Pagado: <b>${fmtNum(pct, 1)}%</b> del mes · resta ${fmtNum(100 - pct, 1)}%</div>
      </div>
      <div class="stat paid">
        <div class="label">Pagado</div>
        <div class="value">${money(paid)}</div>
        <div class="sub">${fmtNum(pct, 1)}% del total</div>
      </div>
      <div class="stat reserve clickable" data-action="reserve" role="button" tabindex="0">
        <div class="label">Reservado</div>
        <div class="value">${money(reservedTotal())}</div>
        <div class="sub">${reserveList().length} carga${reserveList().length === 1 ? '' : 's'} · <span class="tap">+ Cargar reserva</span></div>
      </div>
      <div class="stat clickable" data-action="add-extra" role="button" tabindex="0">
        <div class="label">Imprevistos</div>
        <div class="value">${money(extras)}</div>
        <div class="sub">incluidos en el total · <span class="tap">+ Cargar imprevisto</span></div>
      </div>`;
  }

  function renderCalendar() {
    const dim = daysInMonth();
    const t = todayDay();
    $('#calendarHead').innerHTML = `<span>${MONTHS[state.month]} ${state.year}</span>
      <button class="btn btn-ghost btn-sm" data-action="go-today">Hoy</button>`;
    const first = (new Date(state.year, state.month, 1).getDay() + 6) % 7; // lunes = 0
    let html = DOW.map((d) => `<div class="cal-dow">${d}</div>`).join('');
    for (let i = 0; i < first; i++) html += '<div class="cal-day empty"></div>';
    for (let d = 1; d <= dim; d++) {
      const dueToday = gastos().filter((e) => dueOf(e) === d);
      const amt = round2(dueToday.reduce((a, e) => a + toCover(e), 0));
      let flag = '';
      if (d <= t) {
        let worst = null;
        gastos().forEach((e) => {
          if (!visibleOn(e, d)) return;
          const s = statusOn(e, d).st;
          if (s !== 'paid' && (worst == null || ST_RANK[s] < ST_RANK[worst])) worst = s;
        });
        if (worst) flag = `<i class="flag dot-${worst}" title="${ST_LABEL[worst]}"></i>`;
        else if (dueToday.length) flag = '<i class="flag dot-paid" title="Todo pagado"></i>';
      }
      html += `<button class="cal-day ${d === t ? 'today' : ''} ${d === ui.day ? 'selected' : ''}" data-action="pick-day" data-day="${d}">
        <span class="n">${d}</span>${amt ? `<span class="amt">${shortMoney(amt)}</span>` : (dueToday.length ? '<span class="amt">✓</span>' : '')}${flag}</button>`;
    }
    $('#calendar').innerHTML = html;
  }

  function shortMoney(n) {
    if (n >= 1e6) return '$' + fmtNum(n / 1e6, 1) + 'M';
    if (n >= 1e3) return '$' + fmtNum(Math.round(n / 1e3), 0) + 'k';
    return '$' + Math.round(n);
  }

  function itemHtml(e, d) {
    const s = statusOn(e, d);
    // Ya pagado del todo, aunque sea con pagos de días posteriores: se muestra tachado igual.
    const settledLater = s.st !== 'paid' && isPaid(e);
    const done = s.st === 'paid' || settledLater;
    const lastPayDay = e.payments.length ? Math.max(...e.payments.map((p) => p.day)) : null;
    const badges = [`<span class="local">${esc(e.name)}</span>`];
    if (settledLater) badges.push(`<span class="badge b-paid">✓ Pagado el día ${lastPayDay}</span>`);
    else if (s.st === 'critical') badges.push(`<span class="badge b-critical">Ultra prioritario · ${s.overdue} días</span>`);
    else if (s.st === 'priority') badges.push(`<span class="badge b-priority">Prioritario · ${s.overdue} día${s.overdue === 1 ? '' : 's'}</span>`);
    if (s.st === 'paid') badges.push('<span class="badge b-paid">✓ Pagado</span>');
    if (!done && s.through > 0) badges.push(`<span class="badge b-partial">Parcial: ${money(s.through)}</span>`);
    if (e.autoDebit) badges.push('<span class="badge b-cat">Débito automático</span>');
    // Pagos cargados en días posteriores al que se está mirando (todavía no completan el gasto)
    const later = e.payments.filter((p) => p.day > d);
    if (!done && later.length) {
      const laterSum = round2(later.reduce((a, p) => a + p.amount, 0));
      badges.push(`<span class="badge b-cat">+ ${money(laterSum)} pagado después (día ${Math.max(...later.map((p) => p.day))})</span>`);
    }
    const resv = reservedFor(e);
    if (!done && resv > 0) badges.push(`<span class="badge b-reserve">Reservado ${money(resv)}${toCover(e) > 0 ? ' · falta ' + money(toCover(e)) : ' · completo'}</span>`);
    const due = dueOf(e);
    const venc = due == null ? 'Sin fecha' : (s.overdue && !done ? `Vencía el ${due}` : `Vence el ${due}`);
    const btn = done
      ? `<button class="btn btn-ghost btn-sm" data-action="pay" data-id="${e.id}">Ver pagos</button>`
      : `<button class="btn btn-success btn-sm" data-action="pay" data-id="${e.id}">Pagar</button>`;
    return `<div class="item st-${done ? 'paid' : s.st}">
      <div>
        <div class="name">${done ? '✓ ' : ''}${esc(e.category)}</div>
        <div class="info">${badges.join('')}<span>${venc}</span>${e.note ? `<span>· ${esc(e.note)}</span>` : ''}</div>
      </div>
      <div class="amount">
        <div class="big">${money(done ? e.amount : s.rest)}</div>
        <div class="small">${settledLater ? `pagado (último pago el día ${lastPayDay})` : s.st === 'paid' ? (s.today > 0 ? `pagado hoy ${money(s.today)}` : 'pagado') : (s.through > 0 ? `resta de ${money(e.amount)}` : 'a pagar')}</div>
      </div>
      <div class="btns">${btn}<button class="btn btn-ghost btn-sm" data-action="edit" data-id="${e.id}" title="Editar">✎</button></div>
    </div>`;
  }

  function renderDayList() {
    const d = ui.day;
    const vis = gastos().filter((e) => visibleOn(e, d)).map((e) => ({ e, s: statusOn(e, d) }));
    const groups = { critical: [], priority: [], today: [], paid: [] };
    vis.forEach((x) => {
      if (x.s.st === 'paid') groups.paid.push(x);
      else if (x.s.st === 'critical') groups.critical.push(x);
      else if (x.s.st === 'priority') groups.priority.push(x);
      else groups.today.push(x);
    });
    // "Vencen hoy" muestra todo lo que vence ese día: lo pendiente arriba y lo pagado abajo, tachado.
    const isDone = (x) => x.s.st === 'paid' || isPaid(x.e);
    const dueList = vis.filter((x) => dueOf(x.e) === d).sort((a, b) => isDone(a) - isDone(b));
    groups.critical.sort((a, b) => isDone(a) - isDone(b) || b.s.overdue - a.s.overdue);
    groups.priority.sort((a, b) => isDone(a) - isDone(b) || b.s.overdue - a.s.overdue);

    const paidToday = round2(gastos().reduce((a, e) => a + e.payments.filter((p) => p.day === d).reduce((b, p) => b + p.amount, 0), 0));
    const newToday = round2(gastos().filter((e) => dueOf(e) === d).reduce((a, e) => a + e.amount, 0));
    const carried = round2([...groups.critical, ...groups.priority].reduce((a, x) => a + (isDone(x) ? 0 : x.s.rest), 0));
    const reservedToday = round2(reserveList().filter((r) => r.day === d).reduce((a, r) => a + r.amount, 0));

    const open = ui.dayOpen;
    const chip = (key, label, amount, n, color) => `<button type="button" class="chip ${open === key ? 'on' : ''} ${n ? '' : 'empty-chip'}" data-action="day-open" data-open="${key}">${label}: <b${color ? ` style="color:${color}"` : ''}>${money(amount)}</b>${n ? ` <span class="arr">(${n}) ${open === key ? '▲' : '▼'}</span>` : ''}</button>`;
    const section = (title, arr) => arr.length ? `<div class="section-title">${title} (${arr.length})</div>` + arr.map((x) => itemHtml(x.e, d)).join('') : '';

    const t = todayDay();
    $('#dayList').innerHTML = `
      <div class="daylist-head">
        <div>
          <h2>${dateLabel(d)}${d === t ? ' · hoy' : ''}</h2>
          <div class="meta">Gastos que corresponde pagar este día</div>
        </div>
        <div class="day-nav">
          <button class="btn btn-ghost btn-sm" data-action="prev-day" ${d <= 1 ? 'disabled' : ''}>‹ Anterior</button>
          <button class="btn btn-ghost btn-sm" data-action="next-day" ${d >= daysInMonth() ? 'disabled' : ''}>Siguiente ›</button>
        </div>
      </div>
      <div class="day-totals">
        ${chip('today', 'Vencen hoy', newToday, dueList.length, '')}
        ${chip('carried', 'Arrastrado', carried, groups.critical.length + groups.priority.length, carried ? '#a16207' : '')}
        ${chip('paid', 'Pagado este día', paidToday, groups.paid.length, 'var(--paid)')}
        ${reservedToday ? `<span>Reservado este día: <b style="color:var(--reserve)">${money(reservedToday)}</b></span>` : ''}
      </div>
      ${vis.length ? (open ? '' : '<div class="hint" style="padding:4px 2px">Tocá “Vencen hoy”, “Arrastrado” o “Pagado este día” para ver los gastos.</div>') : '<div class="empty-state">No hay gastos para este día. 🎉</div>'}
      ${open === 'carried' ? section('🔴 Ultra prioritarios', groups.critical) + section('🟡 Prioritarios (pasaron de días anteriores)', groups.priority) + (groups.critical.length + groups.priority.length ? '' : '<div class="empty-state">No hay gastos arrastrados.</div>') : ''}
      ${open === 'today' ? section('Vencen hoy', dueList) + (dueList.length ? '' : '<div class="empty-state">No vence nada este día.</div>') : ''}
      ${open === 'paid' ? section('✓ Pagados', groups.paid) + (groups.paid.length ? '' : '<div class="empty-state">Todavía no hay pagos de este día.</div>') : ''}
      ${state.expenses.length ? '' : emptyAppHtml()}`;
  }

  function renderNoDate() {
    const list = gastos().filter((e) => e.dueDay == null);
    const pend = list.filter((e) => !isPaid(e));
    const d = todayDay() || 1;
    $('#nodateList').innerHTML = `
      <div class="daylist-head"><div>
        <h2>Gastos sin fecha de vencimiento</h2>
        <div class="meta">${pend.length} pendiente${pend.length === 1 ? '' : 's'} · ${money(pend.reduce((a, e) => a + remaining(e), 0))}. Están en el total, pero no aparecen en el cash flow diario hasta que les asignes un día (✎).</div>
      </div></div>
      ${list.length ? list.map((e) => itemHtml(e, d)).join('') : '<div class="empty-state">No hay gastos sin fecha.</div>'}`;
  }

  function renderChecks() {
    const list = cheques().slice().sort((a, b) => (dueOf(a) ?? 99) - (dueOf(b) ?? 99));
    const total = round2(list.reduce((a, e) => a + e.amount, 0));
    const cobr = round2(list.reduce((a, e) => a + Math.min(paidTotal(e), e.amount), 0));
    const row = (e) => {
      const done = isPaid(e);
      const when = done ? `Cobrado${e.payments.length ? ' el ' + Math.max(...e.payments.map((p) => p.day)) : ''}` : 'Pendiente de cobro';
      return `<div class="item ${done ? 'st-paid' : ''}">
        <div>
          <div class="name">${done ? '✓ ' : ''}${esc(e.name)}</div>
          <div class="info"><span>${dueOf(e) == null ? 'Sin fecha' : 'Fecha ' + dueOf(e)}</span><span class="badge ${done ? 'b-paid' : 'b-cat'}">${when}</span>${e.note ? `<span>· ${esc(e.note)}</span>` : ''}</div>
        </div>
        <div class="amount"><div class="big">${money(e.amount)}</div></div>
        <div class="btns">${done
          ? `<button class="btn btn-ghost btn-sm" data-action="check-undo" data-id="${e.id}">Deshacer</button>`
          : `<button class="btn btn-success btn-sm" data-action="check-cashed" data-id="${e.id}">Marcar cobrado</button>`}
          <button class="btn btn-ghost btn-sm" data-action="edit" data-id="${e.id}" title="Editar">✎</button></div>
      </div>`;
    };
    const pend = list.filter((e) => !isPaid(e)), done = list.filter(isPaid);
    $('#checksList').innerHTML = `
      <div class="daylist-head">
        <div>
          <h2>Cheques</h2>
          <div class="meta">No son un gasto: los cobra el cliente cuando decide. No suman al gasto general ni pasan como prioritarios.</div>
        </div>
        <button class="btn btn-sm" data-action="add-check">+ Cheque</button>
      </div>
      <div class="day-totals">
        <span>Total: <b>${money(total)}</b></span>
        <span>Cobrados: <b style="color:var(--paid)">${money(cobr)}</b></span>
        <span>Pendientes de cobro: <b>${money(total - cobr)}</b></span>
      </div>
      ${list.length ? '' : '<div class="empty-state">No hay cheques cargados.</div>'}
      ${pend.length ? `<div class="section-title">Pendientes de cobro (${pend.length})</div>` + pend.map(row).join('') : ''}
      ${done.length ? `<div class="section-title">Cobrados (${done.length})</div>` + done.map(row).join('') : ''}`;
  }

  function renderReserves() {
    const list = reserveList();
    const withRes = gastos().filter((e) => reservedFor(e) > 0).sort((a, b) => (dueOf(a) ?? 99) - (dueOf(b) ?? 99));
    const missing = round2(withRes.reduce((a, e) => a + toCover(e), 0));
    const loose = ra().loose;
    const expRow = (e) => {
      const r = reservedFor(e), falta = toCover(e), pct = e.amount ? Math.min(100, (r / e.amount) * 100) : 0;
      const done = isPaid(e);
      return `<div class="item st-reserve ${done ? 'st-paid' : ''}">
        <div>
          <div class="name">${done ? '✓ ' : ''}${esc(e.category)}</div>
          <div class="info"><span class="local">${esc(e.name)}</span><span>${dueOf(e) == null ? 'Sin fecha' : 'Vence el ' + dueOf(e)}</span>${done ? '<span class="badge b-paid">✓ Pagado</span>' : (falta > 0 ? `<span class="badge b-reserve">Falta ${money(falta)}</span>` : '<span class="badge b-reserve">Completo</span>')}</div>
          <div class="res-bar"><span style="width:${pct.toFixed(1)}%"></span></div>
        </div>
        <div class="amount"><div class="big" style="color:var(--reserve)">${money(r)}</div><div class="small">reservado de ${money(e.amount)}</div></div>
        <div class="btns"><button class="btn btn-reserve btn-sm" data-action="reserve" data-id="${e.id}">+ Reservar</button></div>
      </div>`;
    };
    const days = [...new Set(list.map((r) => r.day))].sort((a, b) => b - a);
    const label = (r) => {
      const e = r.expenseId ? state.expenses.find((x) => x.id === r.expenseId) : null;
      return `<b>${esc(r.category)}</b>${e ? ' · ' + esc(e.name) : ''}${r.note ? ` · <span class="hint">${esc(r.note)}</span>` : ''}`;
    };
    const dayBlock = (d) => {
      const rs = list.filter((r) => r.day === d);
      const tot = round2(rs.reduce((a, r) => a + r.amount, 0));
      return `<div class="section-title">${cap(dateLabel(d))} · ${money(tot)}</div>` + rs.map((r) => `<div class="res-day">
        <span>${label(r)}</span>
        <span style="white-space:nowrap"><b style="color:var(--reserve)">${money(r.amount)}</b> <button class="link" style="color:var(--critical);margin-left:8px" data-action="del-reserve" data-rid="${r.id}">Deshacer</button></span>
      </div>`).join('');
    };
    $('#reservesList').innerHTML = `
      <div class="daylist-head">
        <div>
          <h2>Reservas</h2>
          <div class="meta">Lo que se va guardando cada día para pagar los gastos. Se descuenta del monto del calendario en el día de vencimiento.</div>
        </div>
        <button class="btn btn-reserve" data-action="reserve">+ Reserva</button>
      </div>
      <div class="day-totals">
        <span>Total reservado: <b style="color:var(--reserve)">${money(reservedTotal())}</b></span>
        <span>Cargas: <b>${list.length}</b></span>
        <span>Falta juntar (de lo reservado): <b>${money(missing)}</b></span>
        ${loose > 0 ? `<span>Sobrante: <b>${money(loose)}</b></span>` : ''}
      </div>
      ${list.length ? '' : '<div class="empty-state">Todavía no hay reservas. Tocá “+ Reserva” para cargar lo que vas guardando.</div>'}
      ${withRes.length ? `<div class="section-title">Por gasto (${withRes.length})</div>` + withRes.map(expRow).join('') : ''}
      ${days.length ? '<div class="section-title" style="margin-top:22px;font-size:13px">Cargas día por día</div>' + days.map(dayBlock).join('') : ''}`;
  }

  /** Historial de todos los pagos hechos (sin cheques), del más reciente al más viejo. */
  function renderPayments() {
    const all = [];
    gastos().forEach((e) => {
      let acc = 0;
      e.payments.slice().sort((a, b) => a.day - b.day).forEach((p) => {
        acc = round2(acc + p.amount);
        all.push({ e, p, completes: acc >= e.amount - 0.005, rest: Math.max(0, round2(e.amount - acc)) });
      });
    });
    const cats = [...new Set(all.map((x) => x.e.category))];
    const f = cats.includes(ui.payCat) ? ui.payCat : '';
    const list = all.filter((x) => !f || x.e.category === f);
    const total = round2(list.reduce((a, x) => a + x.p.amount, 0));
    const row = (x) => `<div class="hist-row">
        <div><div class="hn">${esc(x.e.category)} <span class="hint">· ${esc(x.e.name)}</span></div>
        <div class="hs">Día ${x.p.day} · ${x.p.auto ? '<span class="badge b-cat">Débito automático</span>' : x.completes ? '<span class="badge b-paid">Completó el pago</span>' : `<span class="badge b-partial">Parcial · resta ${money(x.rest)}</span>`}${x.p.by ? ' · por ' + esc(x.p.by) : ''}</div></div>
        <b class="ha" style="color:var(--paid)">${money(x.p.amount)}</b>
        <button type="button" class="btn btn-ghost btn-sm" data-action="pay" data-id="${x.e.id}">Ver</button>
      </div>`;
    $('#paymentsList').innerHTML = `
      <div class="daylist-head">
        <div>
          <h2>Pagos</h2>
          <div class="meta">Historial de todos los pagos hechos en el mes, día por día.</div>
        </div>
        <select id="payCat" style="max-width:240px"><option value="">Todas las categorías</option>${cats.map((c) => `<option ${c === f ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
      </div>
      <div class="day-totals">
        <span>Total pagado: <b style="color:var(--paid)">${money(total)}</b></span>
        <span>Pagos: <b>${list.length}</b></span>
        <span>Parciales: <b>${list.filter((x) => !x.completes).length}</b></span>
      </div>
      ${list.length ? historyByDay(list.map((x, i) => ({ ...x, i, day: x.p.day, amount: x.p.amount })).sort((m, n) => n.i - m.i), row) : '<div class="empty-state">Todavía no hay pagos registrados.</div>'}`;
  }

  function emptyAppHtml() {
    return `<div class="empty-state">
      <p><b>Todavía no hay gastos cargados.</b></p>
      <p>Importá tu Excel de egresos o agregá los gastos a mano.</p>
      <button class="btn" data-action="import">Importar Excel</button>
    </div>`;
  }

  function renderCategories() {
    const cats = allCategories();
    const t = todayDay() || 1;
    $('#categoryList').innerHTML = cats.map((c) => {
      const items = gastos().filter((e) => e.category === c).sort((a, b) => (dueOf(a) ?? 99) - (dueOf(b) ?? 99));
      const total = items.reduce((a, e) => a + e.amount, 0);
      const paid = items.reduce((a, e) => a + Math.min(paidTotal(e), e.amount), 0);
      const pct = total ? (paid / total) * 100 : 0;
      const isExtra = c === EXTRA_CAT;
      const rows = items.map((e) => {
        const s = statusNow(e);
        const dot = `<i class="dot dot-${s}" title="${ST_LABEL[s]}"></i>`;
        return `<div class="cat-row ${s === 'paid' ? 'paid' : ''}">
          <span class="l">${dot}${esc(e.name)} <span class="hint">· ${dueOf(e) == null ? 'sin fecha' : 'día ' + dueOf(e)}</span></span>
          <span class="r">${money(e.amount)} <button class="link" data-action="pay" data-id="${e.id}">${s === 'paid' ? 'ver' : 'pagar'}</button> <button class="link" data-action="edit" data-id="${e.id}">✎</button></span>
        </div>`;
      }).join('');
      const quick = isExtra ? `
        <form class="quick-extra" data-form="quick-extra">
          <input name="name" placeholder="Concepto (ej. reparación)" class="qe-name" required>
          <input name="amount" placeholder="Monto" inputmode="decimal" data-money autocomplete="off" required>
          <input name="day" type="number" min="1" max="${daysInMonth()}" value="${t}" title="Día">
          <button class="btn btn-warn btn-sm" type="submit">Agregar</button>
        </form>` : '';
      return `<div class="card cat-card ${isExtra ? 'extra' : ''}">
        <div class="cat-head"><h3>${esc(c)}</h3><span class="hint">${items.length} gasto${items.length === 1 ? '' : 's'}</span></div>
        <div class="nums">
          <div><span>Total</span><b>${money(total)}</b></div>
          <div><span>Pagado</span><b style="color:var(--paid)">${money(paid)}</b></div>
          <div><span>Restante</span><b>${money(total - paid)}</b></div>
        </div>
        <div class="progress"><span style="width:${pct.toFixed(1)}%"></span></div>
        ${items.length ? `<div class="cat-items">${rows}</div>` : (isExtra ? '<div class="hint" style="margin-top:10px">Sumá acá cualquier gasto extra que surja.</div>' : '')}
        ${quick}
      </div>`;
    }).join('');
  }

  function renderAll() {
    const q = ui.search.trim().toLowerCase();
    const cats = allCategories();
    let list = gastos().filter((e) => (!q || e.name.toLowerCase().includes(q) || (e.note || '').toLowerCase().includes(q)) && (!ui.catFilter || e.category === ui.catFilter));
    list = list.slice().sort((a, b) => (dueOf(a) ?? 99) - (dueOf(b) ?? 99) || a.category.localeCompare(b.category));
    const tot = list.reduce((a, e) => a + e.amount, 0);
    const pd = list.reduce((a, e) => a + Math.min(paidTotal(e), e.amount), 0);
    const rows = list.map((e) => {
      const s = statusNow(e);
      return `<tr class="${s === 'paid' ? 'paid' : ''}">
        <td class="nm">${esc(e.name)}${e.note ? ` <span class="hint">(${esc(e.note)})</span>` : ''}</td>
        <td>${esc(e.category)}</td>
        <td class="num">${dueOf(e) == null ? '—' : dueOf(e)}</td>
        <td class="num">${money(e.amount)}</td>
        <td class="num">${money(paidTotal(e))}</td>
        <td class="num">${money(remaining(e))}</td>
        <td><i class="dot dot-${s}"></i>${ST_LABEL[s]}</td>
        <td style="white-space:nowrap"><button class="link" data-action="pay" data-id="${e.id}">Pagar</button> · <button class="link" data-action="edit" data-id="${e.id}">Editar</button></td>
      </tr>`;
    }).join('');
    $('#allList').innerHTML = `
      <div class="table-tools">
        <input type="search" id="searchInput" placeholder="Buscar gasto…" value="${esc(ui.search)}">
        <select id="catFilter"><option value="">Todas las categorías</option>${cats.map((c) => `<option ${c === ui.catFilter ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
      </div>
      <div class="table-wrap"><table>
        <thead><tr><th>Concepto</th><th>Categoría</th><th class="num">Día</th><th class="num">Monto</th><th class="num">Pagado</th><th class="num">Restante</th><th>Estado</th><th></th></tr></thead>
        <tbody>${rows || `<tr><td colspan="8" class="empty-state">Sin gastos</td></tr>`}</tbody>
        <tfoot><tr><th colspan="3">Total (${list.length})</th><th class="num">${money(tot)}</th><th class="num">${money(pd)}</th><th class="num">${money(tot - pd)}</th><th colspan="2"></th></tr></tfoot>
      </table></div>`;
  }

  // ---------- Modales ----------
  function openModal(html, wide) {
    $('#modalBody').innerHTML = html;
    $('#modal .modal').classList.toggle('wide', wide === true);
    $('#modal .modal').classList.toggle('panel', wide === 'panel');
    $('#modal').classList.remove('hidden');
    const f = $('#modalBody input:not([type=hidden]), #modalBody select');
    if (f) setTimeout(() => f.focus(), 30);
  }
  function closeModal() { $('#modal').classList.add('hidden'); $('#modalBody').innerHTML = ''; pendingImport = null; }

  function dayOptions(sel, allowNone) {
    let h = allowNone ? `<option value="" ${sel == null ? 'selected' : ''}>Sin fecha</option>` : '';
    for (let d = 1; d <= daysInMonth(); d++) h += `<option value="${d}" ${d === sel ? 'selected' : ''}>${d}</option>`;
    return h;
  }

  function openExpenseModal(id, preset) {
    const e = id ? state.expenses.find((x) => x.id === id) : null;
    const v = e || Object.assign({ name: '', category: allCategories()[0] || EXTRA_CAT, amount: '', dueDay: ui.day, note: '', autoDebit: false }, preset || {});
    const cats = allCategories(true);
    const history = e && e.payments.length ? `<div class="history"><b>Pagos registrados</b>${paymentRows(e)}</div>` : '';
    openModal(`
      <h2>${e ? (isCheck(e) ? 'Editar cheque' : 'Editar gasto') : (v.category === EXTRA_CAT ? 'Nuevo imprevisto' : isCheck(v) ? 'Nuevo cheque' : 'Nuevo gasto')}</h2>
      <form data-form="expense" data-id="${e ? e.id : ''}">
        <div class="form-grid">
          <div class="field full"><label>Concepto</label><input name="name" value="${esc(v.name)}" required></div>
          <div class="field"><label>Categoría</label>
            <input name="category" list="catList" value="${esc(v.category)}" required>
            <datalist id="catList">${cats.map((c) => `<option value="${esc(c)}">`).join('')}</datalist>
          </div>
          <div class="field"><label>Monto</label><input name="amount" inputmode="decimal" data-money autocomplete="off" value="${amountInput(v.amount)}" required></div>
          <div class="field"><label>Día de vencimiento</label><select name="dueDay">${dayOptions(v.dueDay, true)}</select></div>
          <div class="field"><label>Nota (opcional)</label><input name="note" value="${esc(v.note || '')}"></div>
          <label class="check full"><input type="checkbox" name="autoDebit" ${v.autoDebit ? 'checked' : ''}> Débito automático: se paga solo el día de vencimiento y no pasa a los días siguientes</label>
        </div>
        ${e && e.amount !== e.originalAmount && e.originalAmount != null ? `<div class="hint">Monto original importado: ${money(e.originalAmount)}</div>` : ''}
        ${history}
        <div class="modal-actions">
          ${e ? `<button type="button" class="btn btn-danger" data-action="delete" data-id="${e.id}">Eliminar</button>` : ''}
          <span class="spacer"></span>
          <button type="button" class="btn btn-ghost" data-action="close">Cancelar</button>
          <button type="submit" class="btn">Guardar</button>
        </div>
      </form>`);
  }

  function paymentRows(e) {
    return e.payments.slice().sort((a, b) => a.day - b.day).map((p) => `<div class="row">
      <span>Día ${p.day} · <b>${money(p.amount)}</b>${p.auto ? ' · <span class="hint">débito automático</span>' : ''}${p.by ? ` · <span class="hint">por ${esc(p.by)}</span>` : ''}</span>
      <button type="button" class="link" style="color:var(--critical)" data-action="del-payment" data-id="${e.id}" data-pid="${p.id}">Deshacer</button>
    </div>`).join('');
  }

  function openPayModal(id) {
    const e = state.expenses.find((x) => x.id === id);
    if (!e) return;
    const rest = remaining(e);
    openModal(`
      <h2>${esc(e.category)}<div class="hint" style="font-size:15px;font-weight:600;color:var(--text)">${esc(e.name)}</div></h2>
      <div class="pay-summary">
        <div><span>Monto</span><b>${money(e.amount)}</b></div>
        <div><span>Pagado</span><b style="color:var(--paid)">${money(paidTotal(e))}</b></div>
        <div><span>Restante</span><b>${money(rest)}</b></div>
      </div>
      ${rest > 0 ? `
      <div class="field" style="margin-bottom:12px"><label>Registrar el pago en el día</label><select id="payDay">${dayOptions(ui.day, false)}</select></div>
      <div class="pay-options">
        <div class="pay-option">
          <h4>Pago completo</h4>
          <div class="hint" style="margin-bottom:10px">Se paga ${money(rest)} y queda tachado en verde.</div>
          <button class="btn btn-success" style="width:100%" data-action="pay-full" data-id="${e.id}">Pagar todo</button>
        </div>
        <div class="pay-option">
          <h4>Pago parcial</h4>
          <input id="partialAmount" inputmode="decimal" data-money autocomplete="off" placeholder="Monto pagado">
          <button class="btn" style="width:100%" data-action="pay-partial" data-id="${e.id}">Registrar parcial</button>
        </div>
      </div>
      <div class="hint">Si no se completa, el saldo pasa automáticamente al día siguiente como prioritario.</div>` : `<div class="empty-state" style="padding:10px">✓ Este gasto está pagado por completo${e.payments.length ? ` (último pago el día ${Math.max(...e.payments.map((p) => p.day))})` : ''}.</div>`}
      ${e.payments.length ? `<div class="history"><b>Pagos registrados</b>${paymentRows(e)}</div>` : ''}
      <div class="modal-actions">
        <button class="btn btn-ghost" data-action="edit" data-id="${e.id}">Editar gasto</button>
        ${isCheck(e) || rest <= 0 ? '' : `<button class="btn btn-ghost" data-action="reserve" data-id="${e.id}">Reservar</button>`}
        <span class="spacer"></span>
        <button class="btn btn-ghost" data-action="close">Cerrar</button>
      </div>`);
  }

  function reserveExpenseOptions(cat, selId) {
    const items = gastos().filter((e) => e.category === cat).sort((a, b) => (dueOf(a) ?? 99) - (dueOf(b) ?? 99));
    return `<option value="">${items.length > 1 ? 'Toda la categoría (se reparte por vencimiento)' : 'Toda la categoría'}</option>` +
      items.map((e) => `<option value="${e.id}" ${e.id === selId ? 'selected' : ''}>${esc(e.name)} · ${dueOf(e) == null ? 'sin fecha' : 'día ' + dueOf(e)} · ${money(e.amount)}</option>`).join('');
  }

  /** Historial agrupado por día (más reciente arriba). rowFn arma cada fila. */
  function historyByDay(items, rowFn) {
    const days = [...new Set(items.map((x) => x.day))].sort((a, b) => b - a);
    return days.map((d) => {
      const rs = items.filter((x) => x.day === d);
      const tot = round2(rs.reduce((a, x) => a + x.amount, 0));
      return `<div class="hist-day"><span>${cap(dateLabel(d))}</span><b>${money(tot)}</b></div>` + rs.map(rowFn).join('');
    }).join('');
  }

  function openReserveModal(expenseId) {
    const pre = expenseId ? state.expenses.find((x) => x.id === expenseId) : null;
    const cats = allCategories().filter((c) => gastos().some((e) => e.category === c));
    const cat = pre ? pre.category : (cats.includes(ui.resCat) ? ui.resCat : cats[0]);
    const t = ui.resDay || todayDay() || 1;
    const list = reserveList().map((r) => ({ ...r, day: r.day || 1 }));
    const loose = ra().loose;
    const row = (r) => {
      const e = r.expenseId ? state.expenses.find((x) => x.id === r.expenseId) : null;
      return `<div class="hist-row">
        <div><div class="hn">${esc(r.category)}</div><div class="hs">${e ? esc(e.name) : 'Toda la categoría'}${r.note ? ' · ' + esc(r.note) : ''}</div></div>
        <b class="ha" style="color:var(--reserve)">${money(r.amount)}</b>
        <button type="button" class="link" style="color:var(--critical)" data-action="del-reserve" data-rid="${r.id}">Deshacer</button>
      </div>`;
    };
    openModal(`
      <div class="panel-head">
        <div><h2>Reservas</h2><div class="hint">Cargá lo que vas guardando cada día y para qué gasto. Se descuenta del monto que muestra el calendario en el día de vencimiento.</div></div>
        <button class="btn btn-ghost" data-action="close">Cerrar</button>
      </div>
      <div class="panel-grid">
        <div class="panel-side">
          <h3>Nueva reserva</h3>
          <form data-form="reserve">
            <div class="form-grid">
              <div class="field"><label>Día</label><select name="day">${dayOptions(t, false)}</select></div>
              <div class="field"><label>Monto</label><input name="amount" inputmode="decimal" data-money autocomplete="off" required></div>
              <div class="field full"><label>Concepto</label><select name="category" id="resCat">${cats.map((c) => `<option ${c === cat ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></div>
              <div class="field full"><label>Gasto / local</label><select name="expenseId" id="resExp">${reserveExpenseOptions(cat, pre && pre.id)}</select></div>
              <div class="field full"><label>Nota (opcional)</label><input name="note"></div>
            </div>
            <button type="submit" class="btn btn-reserve" style="width:100%;margin-top:14px">Agregar reserva</button>
          </form>
          <div class="pay-summary" style="margin:16px 0 0">
            <div><span>Total reservado</span><b style="color:var(--reserve)">${money(reservedTotal())}</b></div>
            <div><span>Cargas</span><b>${list.length}</b></div>
            <div><span>Sobrante</span><b>${money(loose)}</b></div>
          </div>
          ${loose > 0 ? '<div class="hint" style="margin-top:8px">“Sobrante”: lo reservado que supera el total de esa categoría o gasto.</div>' : ''}
        </div>
        <div class="panel-main">
          <h3>Historial de reservas <span class="hint">(${list.length})</span></h3>
          <div class="panel-list">${list.length ? historyByDay(list, row) : '<div class="empty-state">Todavía no hay reservas cargadas.</div>'}</div>
        </div>
      </div>`, 'panel');
  }

  function openExtraModal() {
    const items = gastos().filter((e) => e.category === EXTRA_CAT).map((e) => ({ e, day: e.dueDay || 1, amount: e.amount }));
    const total = round2(items.reduce((a, x) => a + x.amount, 0));
    const paid = round2(items.reduce((a, x) => a + Math.min(paidTotal(x.e), x.amount), 0));
    const t = ui.extraDay || todayDay() || 1;
    const row = (x) => {
      const e = x.e, done = isPaid(e), part = !done && paidTotal(e) > 0;
      return `<div class="hist-row ${done ? 'paid' : ''}">
        <div><div class="hn">${done ? '✓ ' : ''}${esc(e.name)}</div><div class="hs">${done ? '<span class="badge b-paid">Pagado</span>' : part ? `<span class="badge b-partial">Parcial: ${money(paidTotal(e))}</span>` : '<span class="badge b-cat">Pendiente</span>'}${e.note ? ' · ' + esc(e.note) : ''}</div></div>
        <b class="ha">${money(e.amount)}</b>
        <span style="white-space:nowrap">
          <button type="button" class="btn btn-sm ${done ? 'btn-ghost' : 'btn-success'}" data-action="pay" data-id="${e.id}">${done ? 'Ver' : 'Pagar'}</button>
          <button type="button" class="btn btn-ghost btn-sm" data-action="edit" data-id="${e.id}" title="Editar">✎</button>
        </span>
      </div>`;
    };
    openModal(`
      <div class="panel-head">
        <div><h2>Imprevistos</h2><div class="hint">Gastos extra que surgen en el mes. Se suman al gasto general y aparecen en el calendario el día que cargues.</div></div>
        <button class="btn btn-ghost" data-action="close">Cerrar</button>
      </div>
      <div class="panel-grid">
        <div class="panel-side">
          <h3>Nuevo imprevisto</h3>
          <form data-form="extra">
            <div class="form-grid">
              <div class="field full"><label>Concepto</label><input name="name" placeholder="Ej. reparación de aire" required></div>
              <div class="field"><label>Monto</label><input name="amount" inputmode="decimal" data-money autocomplete="off" required></div>
              <div class="field"><label>Día</label><select name="day">${dayOptions(t, false)}</select></div>
              <div class="field full"><label>Nota (opcional)</label><input name="note"></div>
            </div>
            <button type="submit" class="btn btn-warn" style="width:100%;margin-top:14px">Agregar imprevisto</button>
          </form>
          <div class="pay-summary" style="margin:16px 0 0">
            <div><span>Total</span><b>${money(total)}</b></div>
            <div><span>Pagado</span><b style="color:var(--paid)">${money(paid)}</b></div>
            <div><span>Pendiente</span><b>${money(total - paid)}</b></div>
          </div>
        </div>
        <div class="panel-main">
          <h3>Historial de imprevistos <span class="hint">(${items.length})</span></h3>
          <div class="panel-list">${items.length ? historyByDay(items, row) : '<div class="empty-state">Todavía no hay imprevistos este mes.</div>'}</div>
        </div>
      </div>`, 'panel');
  }

  function openSettings() {
    const years = [];
    for (let y = now.getFullYear() - 1; y <= now.getFullYear() + 2; y++) years.push(y);
    openModal(`
      <h2>Ajustes</h2>
      <div class="form-grid">
        <div class="field"><label>Mes</label><select id="setMonth">${MONTHS.map((m, i) => `<option value="${i}" ${i === state.month ? 'selected' : ''}>${cap(m)}</option>`).join('')}</select></div>
        <div class="field"><label>Año</label><select id="setYear">${years.map((y) => `<option ${y === state.year ? 'selected' : ''}>${y}</option>`).join('')}</select></div>
      </div>
      <div class="modal-actions" style="justify-content:flex-start"><button class="btn" data-action="save-month">Guardar mes</button></div>
      <hr style="border:none;border-top:1px solid var(--border);margin:18px 0">
      <div class="section-title" style="margin-top:0">Nuevo mes</div>
      <div class="hint">Mantiene los gastos fijos con sus días y montos, borra todos los pagos, las reservas y los imprevistos, y pasa al mes siguiente.</div>
      <div class="modal-actions" style="justify-content:flex-start"><button class="btn btn-ghost" data-action="new-month">Empezar mes siguiente</button></div>
      <div class="section-title">Copia de seguridad</div>
      <div class="hint">Los datos se guardan solo en este navegador. Descargá una copia para pasarlos a otra computadora.</div>
      <div class="modal-actions" style="justify-content:flex-start">
        <button class="btn btn-ghost" data-action="export-json">Descargar copia</button>
        <button class="btn btn-ghost" data-action="import-json">Restaurar copia</button>
        <input type="file" id="jsonInput" accept=".json" hidden>
      </div>
      <div class="section-title">Zona peligrosa</div>
      <div class="modal-actions" style="justify-content:flex-start"><button class="btn btn-danger" data-action="wipe">Borrar todo</button></div>
      ${server.on ? `<div class="section-title">Sesión</div>
      <div class="hint">Los cambios se comparten con todos los que ingresan con la contraseña.</div>
      <div class="modal-actions" style="justify-content:flex-start"><button class="btn btn-ghost" data-action="logout">Cerrar sesión</button></div>` : ''}
      <div class="modal-actions"><button class="btn btn-ghost" data-action="close">Cerrar</button></div>`);
  }

  // ---------- Importar Excel ----------
  let pendingImport = null;

  /**
   * Formato esperado (el de la planilla de egresos): bloques por categoría.
   *   [Categoría] | vencimientos | $ monto | (nota)
   *   concepto    | día          | monto   | nota
   *   ...
   *   TOTAL       |              | total
   * Los bloques pueden estar uno al lado del otro y uno debajo del otro.
   */
  function parseWorkbook(wb) {
    const items = [], skipped = [], blocks = [];
    wb.SheetNames.forEach((sheetName) => {
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { header: 1, raw: true, defval: '' });
      const txt = (r, c) => { const v = (rows[r] || [])[c]; return v instanceof Date ? '' : String(v == null ? '' : v).trim(); };
      const headers = [];
      rows.forEach((row, r) => row.forEach((_, c) => {
        if (txt(r, c) && /venc|d[ií]a|fecha/i.test(txt(r, c + 1)) && !/venc/i.test(txt(r, c))) headers.push({ r, c });
      }));
      const headerCols = new Set(headers.map((h) => h.c));
      headers.forEach(({ r, c }) => {
        const category = cap(txt(r, c));
        const block = { category, count: 0, sum: 0, excelTotal: null };
        for (let rr = r + 1; rr < rows.length; rr++) {
          const name = txt(rr, c);
          if (!name) break;
          if (/venc|d[ií]a|fecha/i.test(txt(rr, c + 1)) && !/^total/i.test(name)) break; // empieza otro bloque
          const amount = parseAmount((rows[rr] || [])[c + 2]);
          if (/^total/i.test(name)) { block.excelTotal = isNaN(amount) ? null : amount; break; }
          const noteRaw = headerCols.has(c + 3) ? '' : txt(rr, c + 3);
          const days = parseDays((rows[rr] || [])[c + 1]);
          if (isNaN(amount) || amount <= 0) { skipped.push({ category, name, reason: 'sin monto' }); continue; }
          const base = { category, note: cap(noteRaw), amount: round2(amount) };
          if (days.length > 1) {
            // Ej: "9 y 14" → se divide en cuotas iguales, una por día
            const part = round2(amount / days.length);
            days.forEach((d, i) => {
              const amt = i === days.length - 1 ? round2(amount - part * (days.length - 1)) : part;
              items.push(Object.assign({}, base, { name: `${cap(name)} (${i + 1}/${days.length})`, amount: amt, dueDay: d }));
            });
          } else {
            items.push(Object.assign({}, base, { name: cap(name), dueDay: days[0] || null }));
          }
          block.count++; block.sum = round2(block.sum + amount);
        }
        if (block.count || block.excelTotal) blocks.push(block);
      });
    });
    return { items, skipped, blocks };
  }

  function handleExcelFile(file) {
    if (!window.XLSX) { toast('No se pudo cargar el lector de Excel.'); return; }
    const reader = new FileReader();
    reader.onload = (ev) => {
      let parsed;
      try {
        const wb = XLSX.read(new Uint8Array(ev.target.result), { type: 'array', cellDates: true });
        parsed = parseWorkbook(wb);
      } catch (err) {
        console.error(err);
        toast('No se pudo leer el archivo. ¿Es un Excel válido?');
        return;
      }
      if (!parsed.items.length) {
        openModal(`<h2>No encontré gastos</h2>
          <p>El archivo debe tener bloques con este formato:</p>
          <div class="preview"><table><tr><th>Categoría</th><th>vencimientos</th><th>$ monto</th></tr><tr><td>concepto</td><td>11</td><td>376627</td></tr><tr><td>TOTAL</td><td></td><td>…</td></tr></table></div>
          <div class="modal-actions"><button class="btn" data-action="close">Entendido</button></div>`);
        return;
      }
      parsed.fileName = file.name;
      pendingImport = parsed;
      showImportPreview(parsed);
    };
    reader.readAsArrayBuffer(file);
  }

  function showImportPreview(p) {
    const total = round2(p.items.reduce((a, e) => a + e.amount, 0));
    const noDate = p.items.filter((e) => e.dueDay == null);
    const rows = p.blocks.map((b) => {
      const ok = b.excelTotal == null || Math.abs(b.excelTotal - b.sum) < 1;
      return `<tr><td>${esc(b.category)}</td><td class="num">${b.count}</td><td class="num">${money(b.sum)}</td>
        <td class="num">${b.excelTotal == null ? '—' : money(b.excelTotal)}</td><td>${ok ? '✓' : `⚠ el TOTAL del Excel no suma ${money(b.sum - b.excelTotal)}`}</td></tr>`;
    }).join('');
    const has = state.expenses.length > 0;
    openModal(`
      <h2>Importar “${esc(p.fileName)}”</h2>
      <p>Encontré <b>${p.items.length} gastos</b> en <b>${p.blocks.length} categorías</b> por un total de <b>${money(total)}</b>.</p>
      <div class="preview"><table>
        <thead><tr><th>Categoría</th><th class="num">Gastos</th><th class="num">Suma</th><th class="num">TOTAL en Excel</th><th></th></tr></thead>
        <tbody>${rows}</tbody>
      </table></div>
      ${noDate.length ? `<p class="hint">⚠ <b>${noDate.length} sin día de vencimiento</b> (${noDate.map((e) => esc(e.name)).join(', ')}): quedan en “Sin fecha” y podés asignarles un día después.</p>` : ''}
      ${p.items.some((e) => /\(\d+\/\d+\)$/.test(e.name)) ? `<p class="hint">Los gastos con dos días (ej. “9 y 14”) se dividen en cuotas iguales, una por día.</p>` : ''}
      ${p.skipped.length ? `<p class="hint">Se omiten por no tener monto: ${p.skipped.map((s) => esc(s.name) + ' (' + esc(s.category) + ')').join(', ')}.</p>` : ''}
      <div class="form-grid" style="margin-top:12px">
        <div class="field"><label>Mes de los vencimientos</label><select id="impMonth">${MONTHS.map((m, i) => `<option value="${i}" ${i === state.month ? 'selected' : ''}>${cap(m)}</option>`).join('')}</select></div>
        <div class="field"><label>Año</label><input id="impYear" type="number" value="${state.year}"></div>
      </div>
      <div class="modal-actions">
        <button class="btn btn-ghost" data-action="close">Cancelar</button>
        ${has ? `<button class="btn btn-ghost" data-action="import-add">Agregar a los actuales</button>` : ''}
        <button class="btn" data-action="import-replace">${has ? 'Reemplazar todo' : 'Importar'}</button>
      </div>`, true);
  }

  async function applyImport(replace) {
    const p = pendingImport;
    if (!p) return;
    if (replace && state.expenses.some((e) => e.payments.length) && !(await ask('Se van a borrar los gastos y pagos actuales. ¿Continuar?'))) return;
    const month = parseInt($('#impMonth').value, 10), year = parseInt($('#impYear').value, 10) || state.year;
    const newOnes = p.items.map((it) => ({ id: uid(), name: it.name, category: it.category, amount: it.amount, originalAmount: it.amount, dueDay: it.dueDay, note: it.note, payments: [], extra: false }));
    const cats = p.blocks.map((b) => b.category);
    const importedSum = round2(newOnes.filter((e) => !isCheck(e)).reduce((a, e) => a + e.amount, 0));
    if (replace) {
      state = { version: 1, year, month, categories: cats, expenses: newOnes, importedTotal: importedSum, importedFile: p.fileName };
    } else {
      state.year = year; state.month = month;
      cats.forEach((c) => { if (!state.categories.includes(c)) state.categories.push(c); });
      state.expenses = state.expenses.concat(newOnes);
      state.importedTotal = round2((state.importedTotal || 0) + importedSum);
    }
    maintain();
    save();
    closeModal();
    ui.day = defaultDay();
    render();
    toast(`Importados ${newOnes.length} gastos.`);
  }

  // ---------- Acciones ----------
  async function addPayment(id, amount, day) {
    const e = state.expenses.find((x) => x.id === id);
    if (!e) return;
    const rest = remaining(e);
    amount = round2(amount);
    if (!(amount > 0)) { toast('Ingresá un monto válido.'); return false; }
    if (amount > rest + 0.005) {
      if (!(await ask(`El monto supera lo que resta (${money(rest)}). ¿Aumentar el gasto a ${money(paidTotal(e) + amount)}?`))) return false;
      e.amount = round2(paidTotal(e) + amount);
    }
    e.payments.push({ id: uid(), day, amount });
    save();
    return true;
  }

  /** Confirmación propia (la página publicada no permite confirm()). */
  function ask(msg, okLabel) {
    return new Promise((resolve) => {
      const box = $('#confirm');
      box.querySelector('.msg').textContent = msg;
      box.querySelector('[data-ok]').textContent = okLabel || 'Sí, continuar';
      box.classList.remove('hidden');
      const done = (v) => { box.classList.add('hidden'); box.onclick = null; resolve(v); };
      box.onclick = (ev) => {
        ev.stopPropagation();
        if (ev.target.closest('[data-ok]')) done(true);
        else if (ev.target.closest('[data-cancel]') || ev.target === box) done(false);
      };
      setTimeout(() => box.querySelector('[data-ok]').focus(), 30);
    });
  }

  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.remove('hidden');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => t.classList.add('hidden'), 2800);
  }

  async function download(name, text) {
    try {
      const dl = window.claude && claude.use ? await claude.use('downloads') : null;
      if (dl) { await dl.save({ filename: name, data: text }); return; }
    } catch (e) { toast('No se pudo descargar la copia.'); return; }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
  }

  document.addEventListener('click', async (ev) => {
    const tab = ev.target.closest('[data-tab]');
    if (tab) { ui.tab = tab.dataset.tab; render(); return; }
    if (ev.target.id === 'modal') { closeModal(); return; }
    const el = ev.target.closest('[data-action]');
    if (!el) return;
    const a = el.dataset.action, id = el.dataset.id;
    switch (a) {
      case 'pick-day': ui.day = parseInt(el.dataset.day, 10); render(); break;
      case 'go-today': ui.day = defaultDay(); render(); break;
      case 'prev-day': ui.day = Math.max(1, ui.day - 1); render(); break;
      case 'next-day': ui.day = Math.min(daysInMonth(), ui.day + 1); render(); break;
      case 'add-expense': openExpenseModal(null); break;
      case 'add-extra': openExtraModal(); break;
      case 'add-check': openExpenseModal(null, { category: 'Cheques', dueDay: todayDay() || 1 }); break;
      case 'check-cashed': {
        const e = state.expenses.find((x) => x.id === id);
        if (!e || isPaid(e)) break;
        e.payments.push({ id: uid(), day: todayDay() || 1, amount: remaining(e) });
        save(); render(); toast('Cheque marcado como cobrado ✓');
        break;
      }
      case 'check-undo': {
        const e = state.expenses.find((x) => x.id === id);
        if (!e || !(await ask(`¿Volver a poner “${e.name}” como pendiente de cobro?`))) break;
        e.payments = [];
        save(); render();
        break;
      }
      case 'reserve': openReserveModal(id); break;
      case 'day-open': ui.dayOpen = ui.dayOpen === el.dataset.open ? null : el.dataset.open; render(); break;
      case 'del-reserve': {
        if (!(await ask('¿Deshacer esta reserva?'))) break;
        state.reserves = reserveList().filter((r) => r.id !== el.dataset.rid);
        save(); render();
        if (!$('#modal').classList.contains('hidden')) openReserveModal();
        break;
      }
      case 'edit': openExpenseModal(id); break;
      case 'pay': openPayModal(id); break;
      case 'close': closeModal(); break;
      case 'import': $('#fileInput').value = ''; $('#fileInput').click(); break;
      case 'import-replace': await applyImport(true); break;
      case 'import-add': await applyImport(false); break;
      case 'settings': openSettings(); break;
      case 'pay-full': {
        const e = state.expenses.find((x) => x.id === id);
        if (e && await addPayment(id, remaining(e), parseInt($('#payDay').value, 10))) { closeModal(); render(); toast('Pago completo registrado ✓'); }
        break;
      }
      case 'pay-partial': {
        const amt = parseAmount($('#partialAmount').value);
        const e = state.expenses.find((x) => x.id === id);
        if (e && amt >= remaining(e) - 0.005 && amt <= remaining(e) + 0.005) { await addPayment(id, amt, parseInt($('#payDay').value, 10)); closeModal(); render(); toast('Pago completo registrado ✓'); break; }
        if (await addPayment(id, amt, parseInt($('#payDay').value, 10))) { closeModal(); render(); toast('Pago parcial registrado'); }
        break;
      }
      case 'del-payment': {
        const e = state.expenses.find((x) => x.id === id);
        if (!e || !(await ask('¿Deshacer este pago?'))) break;
        e.payments = e.payments.filter((p) => p.id !== el.dataset.pid);
        save(); render();
        if ($('[data-form="expense"]')) openExpenseModal(id); else openPayModal(id);
        break;
      }
      case 'delete': {
        const e = state.expenses.find((x) => x.id === id);
        if (!e || !(await ask(`¿Eliminar “${e.name}”?`))) break;
        state.expenses = state.expenses.filter((x) => x.id !== id);
        save(); closeModal(); render(); toast('Gasto eliminado');
        break;
      }
      case 'save-month': {
        state.month = parseInt($('#setMonth').value, 10);
        state.year = parseInt($('#setYear').value, 10);
        save(); ui.day = defaultDay(); closeModal(); render();
        break;
      }
      case 'new-month': {
        if (!(await ask('Se borran todos los pagos, las reservas y los imprevistos, y se pasa al mes siguiente. ¿Continuar?'))) break;
        state.expenses = state.expenses.filter((e) => e.category !== EXTRA_CAT).map((e) => Object.assign(e, { payments: [] }));
        state.reserves = [];
        state.month = (state.month + 1) % 12;
        if (state.month === 0) state.year++;
        state.importedTotal = round2(gastos().reduce((a, e) => a + e.amount, 0));
        maintain(); save(); ui.day = defaultDay(); closeModal(); render(); toast('Nuevo mes iniciado');
        break;
      }
      case 'export-json': await download(`cashflow-${state.year}-${String(state.month + 1).padStart(2, '0')}.json`, JSON.stringify(state, null, 2)); break;
      case 'import-json': $('#jsonInput').click(); break;
      case 'logout': logout(); break;
      case 'wipe': {
        if (!(await ask('¿Borrar todos los gastos y pagos? No se puede deshacer.'))) break;
        state = emptyState(); save(); ui.day = defaultDay(); closeModal(); render();
        break;
      }
    }
  });

  document.addEventListener('submit', (ev) => {
    const f = ev.target;
    ev.preventDefault();
    if (f.dataset.form === 'login') { doLogin(f); return; }
    if (f.dataset.form === 'expense') {
      const fd = new FormData(f);
      const amount = parseAmount(fd.get('amount'));
      if (!(amount > 0)) { toast('Ingresá un monto válido.'); return; }
      const data = {
        name: cap(fd.get('name')),
        category: cap(fd.get('category')) || EXTRA_CAT,
        amount: round2(amount),
        dueDay: fd.get('dueDay') ? parseInt(fd.get('dueDay'), 10) : null,
        note: String(fd.get('note') || '').trim(),
        autoDebit: fd.get('autoDebit') === 'on',
      };
      if (f.dataset.id) {
        Object.assign(state.expenses.find((x) => x.id === f.dataset.id), data);
      } else {
        state.expenses.push(Object.assign({ id: uid(), payments: [], extra: data.category === EXTRA_CAT, originalAmount: data.amount }, data));
      }
      if (data.category !== EXTRA_CAT && !state.categories.includes(data.category)) state.categories.push(data.category);
      maintain(); save(); closeModal(); render(); toast('Guardado');
    }
    if (f.dataset.form === 'reserve') {
      const fd = new FormData(f);
      const amount = parseAmount(fd.get('amount'));
      if (!(amount > 0)) { toast('Ingresá un monto válido.'); return; }
      const r = { id: uid(), day: parseInt(fd.get('day'), 10) || todayDay() || 1, amount: round2(amount), category: String(fd.get('category') || ''), expenseId: fd.get('expenseId') || null, note: String(fd.get('note') || '').trim() };
      state.reserves = reserveList().concat([r]);
      ui.resDay = r.day; ui.resCat = r.category;
      save(); render(); openReserveModal(); toast(`Reserva de ${money(r.amount)} agregada`);
      return;
    }
    if (f.dataset.form === 'extra') {
      const fd = new FormData(f);
      const amount = parseAmount(fd.get('amount'));
      if (!(amount > 0)) { toast('Ingresá un monto válido.'); return; }
      const name = cap(fd.get('name'));
      if (!name) { toast('Poné un concepto.'); return; }
      const day = Math.min(daysInMonth(), Math.max(1, parseInt(fd.get('day'), 10) || todayDay() || 1));
      state.expenses.push({ id: uid(), name, category: EXTRA_CAT, amount: round2(amount), originalAmount: round2(amount), dueDay: day, note: String(fd.get('note') || '').trim(), payments: [], extra: true });
      ui.extraDay = day;
      save(); render(); openExtraModal(); toast(`Imprevisto de ${money(amount)} agregado`);
      return;
    }
    if (f.dataset.form === 'quick-extra') {
      const fd = new FormData(f);
      const amount = parseAmount(fd.get('amount'));
      if (!(amount > 0)) { toast('Ingresá un monto válido.'); return; }
      const day = Math.min(daysInMonth(), Math.max(1, parseInt(fd.get('day'), 10) || todayDay() || 1));
      state.expenses.push({ id: uid(), name: cap(fd.get('name')), category: EXTRA_CAT, amount: round2(amount), originalAmount: round2(amount), dueDay: day, note: '', payments: [], extra: true });
      save(); render(); toast('Imprevisto agregado');
    }
  });

  document.addEventListener('input', (ev) => {
    if (ev.target.matches && ev.target.matches('input[data-money]')) {
      // Pone los puntos de miles mientras se escribe, sin mover el cursor.
      const el = ev.target, old = el.value;
      const caret = el.selectionStart == null ? old.length : el.selectionStart;
      const before = old.slice(0, caret);
      const keep = before.replace(/[^\d,]/g, '').length;
      const val = fmtTyping(old);
      el.value = val;
      let pos = 0, seen = 0;
      while (pos < val.length && seen < keep) { if (/[\d,]/.test(val[pos])) seen++; pos++; }
      try { el.setSelectionRange(pos, pos); } catch (e) { /* algunos tipos no aceptan */ }
      return;
    }
    if (ev.target.id === 'searchInput') {
      ui.search = ev.target.value;
      const pos = ev.target.selectionStart;
      renderAll();
      const s = $('#searchInput'); s.focus(); s.setSelectionRange(pos, pos);
    }
  });
  document.addEventListener('change', (ev) => {
    if (ev.target.id === 'catFilter') { ui.catFilter = ev.target.value; renderAll(); }
    if (ev.target.id === 'payCat') { ui.payCat = ev.target.value; renderPayments(); }
    if (ev.target.id === 'resCat') $('#resExp').innerHTML = reserveExpenseOptions(ev.target.value, null);
    if (ev.target.id === 'fileInput' && ev.target.files[0]) handleExcelFile(ev.target.files[0]);
    if (ev.target.id === 'jsonInput' && ev.target.files[0]) {
      const r = new FileReader();
      r.onload = () => {
        try {
          const s = JSON.parse(r.result);
          if (!Array.isArray(s.expenses)) throw new Error('formato');
          state = s; save(); ui.day = defaultDay(); closeModal(); render(); toast('Copia restaurada');
        } catch (e) { toast('El archivo no es una copia válida.'); }
      };
      r.readAsText(ev.target.files[0]);
    }
  });
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && !$('#modal').classList.contains('hidden')) closeModal();
    if (ev.key === 'Enter' && ev.target.matches && ev.target.matches('.stat.clickable')) ev.target.click();
    if (ev.key === 'Enter' && ev.target.id === 'partialAmount') { ev.preventDefault(); $('[data-action="pay-partial"]').click(); }
  });

  render();
  initCloud();
  setTimeout(() => document.body.classList.add('anim-ready'), 1500);
})();
