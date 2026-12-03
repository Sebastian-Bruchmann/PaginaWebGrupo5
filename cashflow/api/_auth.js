// Autenticación simple para los usuarios del Cash Flow.
// USERS (variable de entorno) = JSON {"Nombre": "contraseña", ...}
// SESSION_SECRET (variable de entorno) = texto aleatorio para firmar las sesiones.
import crypto from 'node:crypto';

const SESSION_DAYS = 30;

const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();

export function users() {
  try { return JSON.parse(process.env.USERS || '{}'); } catch { return {}; }
}

function safeEq(a, b) {
  const A = Buffer.from(String(a));
  const B = Buffer.from(String(b));
  return A.length === B.length && crypto.timingSafeEqual(A, B);
}

function sign(data) {
  return crypto.createHmac('sha256', process.env.SESSION_SECRET || '').update(data).digest('base64url');
}

/** Devuelve el nombre del usuario si nombre y contraseña son correctos. */
export function findUser(name, password) {
  for (const [n, p] of Object.entries(users())) {
    if (norm(n) === norm(name) && safeEq(p, password || '')) return n;
  }
  return null;
}

export function makeToken(name) {
  const payload = Buffer.from(JSON.stringify({ n: name, e: Date.now() + SESSION_DAYS * 864e5 })).toString('base64url');
  return payload + '.' + sign(payload);
}

/** Nombre del usuario de la sesión, o null. Quitar a alguien de USERS le corta el acceso. */
export function readToken(request) {
  if (!process.env.SESSION_SECRET) return null;
  const token = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const [payload, sig] = token.split('.');
  if (!payload || !sig || !safeEq(sign(payload), sig)) return null;
  try {
    const d = JSON.parse(Buffer.from(payload, 'base64url').toString());
    if (!d || d.e < Date.now() || !Object.prototype.hasOwnProperty.call(users(), d.n)) return null;
    return d.n;
  } catch {
    return null;
  }
}

export function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}
