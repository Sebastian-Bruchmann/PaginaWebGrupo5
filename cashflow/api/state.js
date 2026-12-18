// Estado compartido del Cash Flow, guardado en un Vercel Blob privado.
// Las escrituras son condicionales (ETag): si otro usuario guardó antes,
// se responde 409 con el estado actual y la página combina los cambios.
import { get, put, BlobPreconditionFailedError } from '@vercel/blob';
import { readToken, json } from './_auth.js';

const PATH = 'cashflow/estado.json';
const MAX_BYTES = 2 * 1024 * 1024;
// get() devuelve ETags débiles (W/"...") pero If-Match exige uno fuerte: sin esto todo guardado daba conflicto.
const strong = (t) => (t ? String(t).replace(/^W\//, '') : t);

async function readState() {
  const r = await get(PATH, { access: 'private', useCache: false });
  if (!r || r.statusCode !== 200 || !r.stream) return { state: null, etag: null };
  const text = await new Response(r.stream).text();
  return { state: JSON.parse(text), etag: strong(r.blob.etag) };
}

export async function GET(request) {
  if (!readToken(request)) return json({ error: 'Sesión vencida' }, 401);
  try {
    return json(await readState());
  } catch (e) {
    return json({ error: 'No se pudo leer el almacenamiento', detail: String(e && e.message) }, 500);
  }
}

export async function PUT(request) {
  if (!readToken(request)) return json({ error: 'Sesión vencida' }, 401);
  let body;
  try { body = await request.json(); } catch { return json({ error: 'Pedido inválido' }, 400); }
  const state = body && body.state;
  if (!state || typeof state !== 'object' || !Array.isArray(state.expenses)) return json({ error: 'Datos inválidos' }, 400);
  const text = JSON.stringify(state);
  if (text.length > MAX_BYTES) return json({ error: 'Datos demasiado grandes' }, 413);

  const opts = { access: 'private', contentType: 'application/json', addRandomSuffix: false };
  if (body.etag) opts.ifMatch = strong(body.etag);
  else opts.allowOverwrite = false; // primera vez: solo crear

  let result;
  try {
    result = await put(PATH, text, opts);
  } catch (e) {
    const conflict = e instanceof BlobPreconditionFailedError || /precondition|already exists/i.test(String(e && e.message));
    if (conflict) {
      try { return json({ conflict: true, ...(await readState()) }, 409); } catch { /* sigue abajo */ }
    }
    return json({ error: 'No se pudo guardar', detail: String(e && e.message) }, 500);
  }

  // Copia de seguridad diaria (se pisa durante el día). Si falla, no afecta el guardado.
  const day = new Date().toISOString().slice(0, 10);
  try {
    await put(`cashflow/copias/${day}.json`, text, { access: 'private', contentType: 'application/json', addRandomSuffix: false, allowOverwrite: true });
  } catch { /* ignorar */ }

  return json({ etag: strong(result.etag) });
}
