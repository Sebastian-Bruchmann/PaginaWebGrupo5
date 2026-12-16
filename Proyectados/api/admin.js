// Panel del encargado: con usuario y contraseña (variables ADMIN_USER y ADMIN_PASS
// del proyecto en Vercel) devuelve los registros de todos los vendedores.
import { ID_OK, HASH, cuerpo, redis, parse, igualSeguro, limpiarMeses } from "./_comun.js";

const espera = (ms) => new Promise((r) => setTimeout(r, ms));

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ error: "metodo" });
  const b = cuerpo(req);
  const U = process.env.ADMIN_USER || "", P = process.env.ADMIN_PASS || "";
  const usuarioOk = U && igualSeguro(String(b.usuario || "").trim().toLowerCase(), U.trim().toLowerCase());
  const claveOk = P && igualSeguro(String(b.clave || ""), P);
  if (!usuarioOk || !claveOk) { await espera(600); return res.status(401).json({ error: "login" }); }

  try {
    if (b.accion === "borrar") {
      const id = String(b.id || "");
      if (!ID_OK.test(id)) return res.status(400).json({ error: "datos" });
      await redis("HDEL", HASH, id);
      return res.status(200).json({ ok: true });
    }

    // Cargar registros recuperados: solo los ids que todavía no existen (no pisa nada).
    if (b.accion === "importar") {
      const lista = Array.isArray(b.registros) ? b.registros.slice(0, 200) : [];
      let cargados = 0;
      for (const r of lista) {
        if (!r || !ID_OK.test(String(r.id || ""))) continue;
        const reg = {
          id: r.id,
          nombre: String(r.nombre || "").trim().slice(0, 60) || "Sin nombre",
          meses: limpiarMeses(r.meses),
          creado: String(r.creado || ""), actualizado: String(r.actualizado || ""),
          recuperado: true
        };
        cargados += await redis("HSETNX", HASH, reg.id, JSON.stringify(reg));
      }
      return res.status(200).json({ ok: true, cargados });
    }

    const plano = (await redis("HGETALL", HASH)) || [];
    const vendedores = [];
    for (let i = 1; i < plano.length; i += 2) {
      const v = parse(plano[i]);
      if (v) { delete v.tokenHash; vendedores.push(v); }
    }
    return res.status(200).json({ ok: true, vendedores });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: "servidor" });
  }
}
