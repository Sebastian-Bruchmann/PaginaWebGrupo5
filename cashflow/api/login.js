import { findUser, makeToken, json } from './_auth.js';

// GET: la página lo usa para saber que hay servidor (modo compartido).
export function GET() {
  return json({ ok: true, app: 'cashflow' });
}

export async function POST(request) {
  let body;
  try { body = await request.json(); } catch { return json({ error: 'Pedido inválido' }, 400); }
  const name = findUser(body && body.user, body && body.password);
  if (!name) {
    await new Promise((r) => setTimeout(r, 700)); // frena intentos repetidos
    return json({ error: 'Usuario o contraseña incorrectos' }, 401);
  }
  return json({ token: makeToken(name), user: name });
}
