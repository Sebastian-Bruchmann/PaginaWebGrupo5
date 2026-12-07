/* Protege el panel de edición con usuario y contraseña (Vercel Routing Middleware).
   Los datos se configuran en Vercel → Project → Settings → Environment Variables:
     ADMIN_USER      (usuario)
     ADMIN_PASSWORD  (contraseña)
   No se guardan en el código. */

export const config = {
  matcher: ["/admin", "/admin.html", "/js/admin.js", "/css/admin.css"],
};

function iguales(a, b) {
  // Comparación en tiempo constante
  if (typeof a !== "string" || typeof b !== "string") return false;
  let dif = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    dif |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return dif === 0;
}

export default function middleware(request) {
  const usuario = process.env.ADMIN_USER;
  const clave = process.env.ADMIN_PASSWORD;

  if (usuario && clave) {
    const auth = request.headers.get("authorization") || "";
    const [tipo, datos] = auth.split(" ");
    if (tipo === "Basic" && datos) {
      try {
        const texto = new TextDecoder().decode(Uint8Array.from(atob(datos), (c) => c.charCodeAt(0)));
        const i = texto.indexOf(":");
        if (iguales(texto.slice(0, i), usuario) && iguales(texto.slice(i + 1), clave)) return; // acceso permitido
      } catch (e) { /* credenciales mal formadas */ }
    }
  }

  return new Response("Acceso restringido al panel de Geo Mayorista.", {
    status: 401,
    headers: {
      "WWW-Authenticate": 'Basic realm="Panel Geo Mayorista", charset="UTF-8"',
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}
