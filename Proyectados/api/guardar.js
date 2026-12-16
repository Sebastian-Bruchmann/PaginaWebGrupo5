// El vendedor guarda (o borra) SU registro. Cada celular tiene un id y una clave
// secreta propios; sin la clave no se puede pisar el registro de otro.
import { ID_OK, HASH, sha, cuerpo, redis, parse, limpiarMeses } from "./_comun.js";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ error: "metodo" });
  const b = cuerpo(req);
  const id = String(b.id || ""), token = b.token;
  if (!ID_OK.test(id) || typeof token !== "string" || token.length < 20 || token.length > 100) {
    return res.status(400).json({ error: "datos" });
  }
  try {
    const previo = parse(await redis("HGET", HASH, id));
    // Un registro recuperado (sin clave) lo reclama el celular que tiene su id.
    if (previo && previo.tokenHash && previo.tokenHash !== sha(token)) return res.status(403).json({ error: "clave" });

    if (b.borrar) {
      if (previo) await redis("HDEL", HASH, id);
      return res.status(200).json({ ok: true });
    }

    const ahora = new Date().toISOString();
    const reg = {
      id,
      nombre: String(b.nombre || "").trim().slice(0, 60) || "Sin nombre",
      meses: limpiarMeses(b.meses),
      tokenHash: sha(token),
      creado: (previo && previo.creado) || ahora,
      actualizado: ahora
    };
    await redis("HSET", HASH, id, JSON.stringify(reg));
    return res.status(200).json({ ok: true, actualizado: ahora });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: "servidor" });
  }
}
