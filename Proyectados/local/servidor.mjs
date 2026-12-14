// Servidor de prueba para trabajar en localhost sin tocar los datos reales.
// Uso:  node Proyectados/local/servidor.mjs   →  http://localhost:8765
// Sirve las páginas e imita /api/guardar y /api/admin guardando todo en
// local/datos-prueba.json (se crea solo, con vendedores de ejemplo).
// Admin local: usuario "hugo", contraseña "prueba".
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const aqui = path.dirname(fileURLToPath(import.meta.url));
const raiz = path.resolve(aqui, "..");
const archivo = path.join(aqui, "datos-prueba.json");
const PUERTO = +process.env.PORT || 8765;
const sha = (s) => crypto.createHash("sha256").update(String(s)).digest("hex");

function ejemplo() {
  const ahora = new Date().toISOString();
  const mk = ahora.slice(0, 7);
  const v = (id, nombre, objetivo, vendido, objOp, vendOp) => ({
    id, nombre, creado: ahora, actualizado: ahora, tokenHash: sha("x" + id),
    meses: { [mk]: { objetivo, vendido, objOp, vendOp } },
  });
  return Object.fromEntries([
    v("vprueba01", "Ana (prueba)", 7500000, 2100000, 25, 6),
    v("vprueba02", "Bruno (prueba)", 9000000, 4300000, 30, 14),
    v("vprueba03", "Carla (prueba)", 5000000, 900000, 40, 9),
  ].map((x) => [x.id, x]));
}
let db = fs.existsSync(archivo) ? JSON.parse(fs.readFileSync(archivo, "utf8")) : ejemplo();
const grabar = () => fs.writeFileSync(archivo, JSON.stringify(db, null, 1));
grabar();

const tipos = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };

http.createServer((req, res) => {
  const url = req.url.split("?")[0];
  if (url.startsWith("/api/")) {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    if (req.method !== "POST") { res.statusCode = 405; return res.end('{"error":"metodo"}'); }
    let b = "";
    req.on("data", (d) => (b += d));
    req.on("end", () => {
      let j = {};
      try { j = JSON.parse(b || "{}"); } catch { res.statusCode = 400; return res.end('{"error":"json"}'); }
      if (url === "/api/guardar") {
        const prev = db[j.id];
        if (prev && prev.tokenHash !== sha(j.token)) { res.statusCode = 403; return res.end('{"error":"clave"}'); }
        if (j.borrar) { delete db[j.id]; grabar(); return res.end('{"ok":true}'); }
        const ahora = new Date().toISOString();
        db[j.id] = { id: j.id, nombre: String(j.nombre || "").slice(0, 60), meses: j.meses || {}, tokenHash: sha(j.token), creado: prev?.creado || ahora, actualizado: ahora };
        grabar();
        return res.end(JSON.stringify({ ok: true, actualizado: ahora }));
      }
      if (url === "/api/admin") {
        if (String(j.usuario || "").trim().toLowerCase() !== "hugo" || j.clave !== "prueba") { res.statusCode = 401; return res.end('{"error":"login"}'); }
        if (j.accion === "borrar") { delete db[j.id]; grabar(); return res.end('{"ok":true}'); }
        return res.end(JSON.stringify({ ok: true, vendedores: Object.values(db).map(({ tokenHash, ...v }) => v) }));
      }
      res.statusCode = 404; res.end("{}");
    });
    return;
  }
  let f = path.normalize(path.join(raiz, decodeURIComponent(url)));
  if (!f.startsWith(raiz) || f.startsWith(aqui)) { res.statusCode = 404; return res.end(); }
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, "index.html");
  if (!fs.existsSync(f)) { res.statusCode = 404; return res.end("No encontrado"); }
  res.setHeader("Content-Type", tipos[path.extname(f)] || "application/octet-stream");
  res.setHeader("Cache-Control", "no-store");
  res.end(fs.readFileSync(f));
}).listen(PUERTO, () => console.log("Proyectados local en http://localhost:" + PUERTO + "  (admin: hugo / prueba)"));
