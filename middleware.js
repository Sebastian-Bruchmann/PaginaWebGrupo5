/* Protege el panel de edición con una página de login y una sesión que vence a los 30 minutos
   (Vercel Routing Middleware). El usuario y la contraseña se configuran en
   Vercel → Project → Settings → Environment Variables:
     ADMIN_USER      (usuario)
     ADMIN_PASSWORD  (contraseña)
     SESSION_SECRET  (opcional: clave para firmar la sesión; si no está se deriva de los dos anteriores)
   No se guardan en el código. Cambiar la contraseña cierra todas las sesiones abiertas. */

export const config = {
  matcher: ["/admin", "/admin.html", "/js/admin.js", "/css/admin.css", "/api/login", "/api/logout"],
};

const DURACION = 30 * 60; // segundos
const COOKIE = "geo_sesion";
const COOKIE_EXP = "geo_sesion_exp"; // visible para el panel (muestra la cuenta regresiva)

function iguales(a, b) {
  // Comparación en tiempo constante
  if (typeof a !== "string" || typeof b !== "string") return false;
  let dif = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    dif |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return dif === 0;
}

async function firmar(texto, secreto) {
  const enc = new TextEncoder();
  const clave = await crypto.subtle.importKey("raw", enc.encode(secreto), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const firma = new Uint8Array(await crypto.subtle.sign("HMAC", clave, enc.encode(texto)));
  return btoa(String.fromCharCode(...firma)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function leerCookie(request, nombre) {
  const c = request.headers.get("cookie") || "";
  const m = c.match(new RegExp("(?:^|;\\s*)" + nombre + "=([^;]*)"));
  return m ? decodeURIComponent(m[1]) : null;
}

function respuestaJSON(datos, status = 200) {
  return new Response(JSON.stringify(datos), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

async function sesionValida(request, secreto) {
  const valor = leerCookie(request, COOKIE);
  if (!valor) return false;
  const [exp, firma] = valor.split(".");
  if (!exp || !firma || !/^\d+$/.test(exp)) return false;
  if (Number(exp) < Math.floor(Date.now() / 1000)) return false;
  return iguales(firma, await firmar("geo:" + exp, secreto));
}

const espera = (ms) => new Promise((r) => setTimeout(r, ms));

export default async function middleware(request) {
  const url = new URL(request.url);
  const usuario = process.env.ADMIN_USER;
  const clave = process.env.ADMIN_PASSWORD;
  const configurado = Boolean(usuario && clave);
  const secreto = process.env.SESSION_SECRET || `geo|${usuario}|${clave}`;

  // ---- Iniciar sesión ----
  if (url.pathname === "/api/login") {
    if (request.method !== "POST") return respuestaJSON({ ok: false, error: "Método no permitido" }, 405);
    if (!configurado) return respuestaJSON({ ok: false, error: "El acceso no está configurado en Vercel." }, 503);
    let datos = {};
    try { datos = await request.json(); } catch (e) { /* cuerpo inválido */ }
    if (iguales(String(datos.usuario || ""), usuario) && iguales(String(datos.clave || ""), clave)) {
      const exp = Math.floor(Date.now() / 1000) + DURACION;
      const token = `${exp}.${await firmar("geo:" + exp, secreto)}`;
      const comunes = `Path=/; Max-Age=${DURACION}; Secure; SameSite=Strict`;
      const headers = new Headers({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      headers.append("Set-Cookie", `${COOKIE}=${token}; ${comunes}; HttpOnly`);
      headers.append("Set-Cookie", `${COOKIE_EXP}=${exp}; ${comunes}`);
      return new Response(JSON.stringify({ ok: true, exp }), { status: 200, headers });
    }
    await espera(700); // frena los intentos de adivinar la contraseña
    return respuestaJSON({ ok: false, error: "Usuario o contraseña incorrectos." }, 401);
  }

  // ---- Cerrar sesión ----
  if (url.pathname === "/api/logout") {
    const headers = new Headers({ Location: "/login.html?salida=1", "Cache-Control": "no-store" });
    headers.append("Set-Cookie", `${COOKIE}=; Path=/; Max-Age=0; Secure; SameSite=Strict; HttpOnly`);
    headers.append("Set-Cookie", `${COOKIE_EXP}=; Path=/; Max-Age=0; Secure; SameSite=Strict`);
    return new Response(null, { status: 302, headers });
  }

  // ---- Archivos del panel ----
  if (configurado && (await sesionValida(request, secreto))) return; // acceso permitido

  if (url.pathname === "/admin" || url.pathname === "/admin.html") {
    return new Response(null, { status: 302, headers: { Location: "/login.html", "Cache-Control": "no-store" } });
  }
  return new Response("Acceso restringido al panel de Geo Mayorista.", {
    status: 401,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}
