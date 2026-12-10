// Funciones compartidas por las rutas /api. Los datos van a un Blob privado de Vercel:
// un archivo por vendedor en vendedores/<id>.json.
import { get } from "@vercel/blob";
import crypto from "node:crypto";

export const ID_OK = /^v[a-z0-9]{4,24}$/;
export const sha = (s) => crypto.createHash("sha256").update(String(s)).digest("hex");
export const ruta = (id) => `vendedores/${id}.json`;

export function cuerpo(req) {
  if (!req.body) return {};
  if (typeof req.body === "string") { try { return JSON.parse(req.body); } catch { return {}; } }
  return req.body;
}

export async function leer(pathOrUrl) {
  let r;
  try { r = await get(pathOrUrl, { access: "private", useCache: false }); }
  catch (e) { if (/not.?found|404/i.test(String(e && e.message))) return null; throw e; }
  if (!r || !r.stream) return null;
  return JSON.parse(await new Response(r.stream).text());
}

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
