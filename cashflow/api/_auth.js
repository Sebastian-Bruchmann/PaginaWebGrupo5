// Acceso al Cash Flow con una contraseña única compartida.
// APP_PASSWORD (variable de entorno en Vercel) = la contraseña.
// Las sesiones se firman con esa misma contraseña: si se cambia, todos
// tienen que volver a ingresar.
import crypto from 'node:crypto';

const SESSION_DAYS = 30;

function secret() {
  return process.env.APP_PASSWORD || '';
}

function safeEq(a, b) {
  const A = Buffer.from(String(a));
  const B = Buffer.from(String(b));
  return A.length === B.length && crypto.timingSafeEqual(A, B);
}

function sign(data) {
  return crypto.createHmac('sha256', 'cashflow:' + secret()).update(data).digest('base64url');
}

export function checkPassword(password) {
  return !!secret() && safeEq(secret(), password || '');
}

export function makeToken() {
  const payload = Buffer.from(JSON.stringify({ e: Date.now() + SESSION_DAYS * 864e5 })).toString('base64url');
  return payload + '.' + sign(payload);
}

/** true si la sesión es válida. */
export function readToken(request) {
  if (!secret()) return false;
  const token = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const [payload, sig] = token.split('.');
  if (!payload || !sig || !safeEq(sign(payload), sig)) return false;
  try {
    const d = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return !!d && d.e > Date.now();
  } catch {
    return false;
  }
}

export function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}
