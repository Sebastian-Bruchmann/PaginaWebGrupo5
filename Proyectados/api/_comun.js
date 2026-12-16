// Funciones compartidas por las rutas /api. Los datos van a Upstash Redis (se conecta
// desde Vercel → Storage). Todos los vendedores viven en un solo hash: campo = id del
// vendedor, valor = su registro en JSON. Guardar cuesta 2 comandos y el panel, 1.
import crypto from "node:crypto";

export const ID_OK = /^v[a-z0-9]{4,24}$/;
export const HASH = "proyectados:vendedores";
export const sha = (s) => crypto.createHash("sha256").update(String(s)).digest("hex");

export function cuerpo(req) {
  if (!req.body) return {};
  if (typeof req.body === "string") { try { return JSON.parse(req.body); } catch { return {}; } }
  return req.body;
}

// Un comando de Redis por la API REST de Upstash, p. ej. redis("HGET", HASH, id).
export async function redis(...cmd) {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) throw new Error("Falta conectar Upstash Redis al proyecto");
  const r = await fetch(url, {
    method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify(cmd)
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error("Redis " + r.status + ": " + (j.error || "sin respuesta"));
  return j.result;
}

export function parse(s) { try { return JSON.parse(s); } catch { return null; } }

// Solo números de cada mes: objetivo/vendido (Acc, en pesos) y objOp/vendOp (operaciones).
export function limpiarMeses(m) {
  const out = {};
  if (!m || typeof m !== "object") return out;
  const num = (x) => { x = Number(x); return Number.isFinite(x) && x >= 0 ? Math.min(x, 1e13) : 0; };
  for (const k of Object.keys(m).slice(0, 60)) {
    if (!/^\d{4}-\d{2}$/.test(k) || !m[k] || typeof m[k] !== "object") continue;
    out[k] = { objetivo: num(m[k].objetivo), vendido: num(m[k].vendido), objOp: num(m[k].objOp), vendOp: num(m[k].vendOp) };
  }
  return out;
}

export function igualSeguro(a, b) {
  const x = Buffer.from(sha(a)), y = Buffer.from(sha(b));
  return crypto.timingSafeEqual(x, y);
}
