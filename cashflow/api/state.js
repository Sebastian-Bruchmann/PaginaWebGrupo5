// Estado compartido del Cash Flow, guardado en Redis (Upstash, conectado desde Vercel).
// Las escrituras son condicionales: cada guardado sube un número de versión. Si otro usuario
// guardó antes, se responde 409 con el estado actual y la página combina los cambios.
// La primera vez se copia lo que había en el Blob (almacenamiento anterior).
import { get } from '@vercel/blob';
import { readToken, json } from './_auth.js';

const KEY = 'cashflow:estado';
const VER = 'cashflow:version';
const BLOB_PATH = 'cashflow/estado.json';
const MAX_BYTES = 900 * 1024;
const BACKUP_DAYS = 90;

// Guarda solo si la versión no cambió desde que la página la leyó (todo en un paso, sin carreras).
const SAVE_IF_SAME = `
local cur = redis.call('GET', KEYS[2]) or '0'
if cur ~= ARGV[2] then return {0, cur} end
redis.call('SET', KEYS[1], ARGV[1])
return {1, tostring(redis.call('INCR', KEYS[2]))}`;

async function redis(...command) {
  const url = process.env.KV_REST_API_URL, token = process.env.KV_REST_API_TOKEN;
  if (!url || !token) throw new Error('Falta conectar Redis al proyecto');
  const res = await fetch(url, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(command),
    cache: 'no-store',
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data || data.error) throw new Error((data && data.error) || `Redis respondió ${res.status}`);
  return data.result;
}

async function saveIfSame(text, etag) {
  const [ok, v] = await redis('EVAL', SAVE_IF_SAME, '2', KEY, VER, text, String(etag || '0'));
  return { ok: Number(ok) === 1, etag: String(v) };
}

/** Lo que había guardado en el Blob antes de pasar a Redis. */
async function readOldBlob() {
  try {
    const r = await get(BLOB_PATH, { access: 'private', useCache: false });
    if (!r || r.statusCode !== 200 || !r.stream) return null;
    return await new Response(r.stream).text();
  } catch { return null; }
}

async function readState() {
  const [text, ver] = await redis('MGET', KEY, VER);
  if (text != null) return { state: JSON.parse(text), etag: String(ver || '0') };
  const old = await readOldBlob();
  if (old) {
    await saveIfSame(old, '0'); // si dos lo hacen a la vez, solo uno lo copia
    const [t2, v2] = await redis('MGET', KEY, VER);
    if (t2 != null) return { state: JSON.parse(t2), etag: String(v2 || '0') };
  }
  return { state: null, etag: null };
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
  if (Buffer.byteLength(text) > MAX_BYTES) return json({ error: 'Datos demasiado grandes' }, 413);

  let result;
  try {
    // Antes de la primera escritura, me aseguro de haber copiado lo del Blob (para no pisarlo).
    if (!body.etag && (await redis('GET', VER)) == null) await readState();
    result = await saveIfSame(text, body.etag);
    if (!result.ok) return json({ conflict: true, ...(await readState()) }, 409);
  } catch (e) {
    return json({ error: 'No se pudo guardar', detail: String(e && e.message) }, 500);
  }

  // Copia de seguridad diaria (se pisa durante el día y se borra sola a los 90 días). Si falla, no afecta el guardado.
  const day = new Date().toISOString().slice(0, 10);
  try { await redis('SET', `cashflow:copia:${day}`, text, 'EX', String(BACKUP_DAYS * 86400)); } catch { /* ignorar */ }

  return json({ etag: result.etag });
}
