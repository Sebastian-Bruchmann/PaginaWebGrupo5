// Panel del encargado: con usuario y contraseña (variables ADMIN_USER y ADMIN_PASS
// del proyecto en Vercel) devuelve los registros de todos los vendedores.
import { list, del } from "@vercel/blob";
import { ID_OK, ruta, cuerpo, leer, igualSeguro } from "./_comun.js";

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
      await del(ruta(id));
      return res.status(200).json({ ok: true });
    }

    const blobs = [];
    let cursor;
    do {
      const r = await list({ prefix: "vendedores/", cursor, limit: 1000 });
      blobs.push(...r.blobs);
      cursor = r.hasMore ? r.cursor : undefined;
    } while (cursor);

    const regs = await Promise.all(blobs.map((x) => leer(x.pathname).catch(() => null)));
    const vendedores = regs.filter(Boolean).map(({ tokenHash, ...v }) => v);
    return res.status(200).json({ ok: true, vendedores });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: "servidor" });
  }
}
