// Servidor de prueba para trabajar en localhost sin tocar los datos reales.
// Uso:  node Proyectados/local/servidor.mjs   →  http://localhost:8765
// Corre el código REAL de /api, pero contra una imitación de Upstash Redis que guarda
// en local/datos-prueba.json (se crea solo, con vendedores de ejemplo).
// Admin local: usuario "hugo", contraseña "prueba".
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";

const aqui = path.dirname(fileURLToPath(import.meta.url));
const raiz = path.resolve(aqui, "..");
const archivo = path.join(aqui, "datos-prueba.json");
const PUERTO = +process.env.PORT || 8765;
const sha = (s) => crypto.createHash("sha256").update(String(s)).digest("hex");

process.env.KV_REST_API_URL = "http://localhost:" + PUERTO + "/__redis";
process.env.KV_REST_API_TOKEN = "token-local";
process.env.ADMIN_USER = "hugo";
process.env.ADMIN_PASS = "prueba";

/* ---------- Imitación de Upstash Redis (solo los comandos que usamos) ---------- */
function ejemplo() {
  const ahora = new Date().toISOString(), mk = ahora.slice(0, 7);
  const v = (id, nombre, objetivo, vendido, objOp, vendOp) => [id, JSON.stringify({
    id, nombre, creado: ahora, actualizado: ahora, tokenHash: sha("x" + id),
    meses: { [mk]: { objetivo, vendido, objOp, vendOp } } })];
  return { "proyectados:vendedores": Object.fromEntries([
    v("vprueba01", "Ana (prueba)", 7500000, 2100000, 25, 6),
    v("vprueba02", "Bruno (prueba)", 9000000, 4300000, 30, 14),
    v("vprueba03", "Carla (prueba)", 5000000, 900000, 40, 9)]) };
}
let db;
try { db = JSON.parse(fs.readFileSync(archivo, "utf8")); if (!db["proyectados:vendedores"]) throw 0; } catch { db = ejemplo(); }
const grabar = () => fs.writeFileSync(archivo, JSON.stringify(db, null, 1));
grabar();
let comandos = 0;
function redis([cmd, key, ...args]) {
  comandos++;
  const h = (db[key] ||= {});
  switch (String(cmd).toUpperCase()) {
    case "HGET": return h[args[0]] ?? null;
    case "HSET": { let n = 0; for (let i = 0; i < args.length; i += 2) { if (!(args[i] in h)) n++; h[args[i]] = String(args[i + 1]); } grabar(); return n; }
    case "HSETNX": { if (args[0] in h) return 0; h[args[0]] = String(args[1]); grabar(); return 1; }
    case "HDEL": { let n = 0; for (const f of args) if (f in h) { delete h[f]; n++; } grabar(); return n; }
    case "HGETALL": return Object.entries(h).flat();
    default: throw new Error("comando no imitado: " + cmd);
  }
}

/* ---------- Adaptador req/res al estilo de las funciones de Vercel ---------- */
const handlers = {};
async function api(nombre, req, res, body) {
  if (!handlers[nombre]) handlers[nombre] = (await import(pathToFileURL(path.join(raiz, "api", nombre + ".js")).href)).default;
  req.body = body;
  res.status = (c) => { res.statusCode = c; return res; };
  res.json = (o) => { res.setHeader("Content-Type", "application/json; charset=utf-8"); res.end(JSON.stringify(o)); return res; };
  await handlers[nombre](req, res);
}

const tipos = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };

http.createServer((req, res) => {
  const url = req.url.split("?")[0];
  let b = "";
  req.on("data", (d) => (b += d));
  req.on("end", async () => {
    try {
      if (url === "/__redis") {
        if (req.headers.authorization !== "Bearer token-local") { res.statusCode = 401; return res.end('{"error":"auth"}'); }
        res.setHeader("Content-Type", "application/json");
        try { return res.end(JSON.stringify({ result: redis(JSON.parse(b)) })); }
        catch (e) { res.statusCode = 400; return res.end(JSON.stringify({ error: e.message })); }
      }
      if (url === "/__comandos") return res.end(String(comandos));
      const m = url.match(/^\/api\/(guardar|admin)$/);
      if (m) return await api(m[1], req, res, b);
      let f = path.normalize(path.join(raiz, decodeURIComponent(url)));
      if (!f.startsWith(raiz) || f.startsWith(aqui) || f.startsWith(path.join(raiz, "api"))) { res.statusCode = 404; return res.end(); }
      if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, "index.html");
      if (!fs.existsSync(f)) { res.statusCode = 404; return res.end("No encontrado"); }
      res.setHeader("Content-Type", tipos[path.extname(f)] || "application/octet-stream");
      res.setHeader("Cache-Control", "no-store");
      res.end(fs.readFileSync(f));
    } catch (e) { console.error(e); res.statusCode = 500; res.end("error"); }
  });
}).listen(PUERTO, () => console.log("Proyectados local en http://localhost:" + PUERTO + "  (admin: hugo / prueba)"));
