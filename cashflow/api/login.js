import { checkPassword, makeToken, json } from './_auth.js';

// GET: la página lo usa para saber que hay servidor (modo compartido).
export function GET() {
  return json({ ok: true, app: 'cashflow' });
}

export async function POST(request) {
  let body;
  try { body = await request.json(); } catch { return json({ error: 'Pedido inválido' }, 400); }
  if (!checkPassword(body && body.password)) {
    await new Promise((r) => setTimeout(r, 1000)); // frena intentos repetidos
    return json({ error: 'Contraseña incorrecta' }, 401);
  }
  return json({ token: makeToken() });
}
