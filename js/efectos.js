/* Geo Mayorista — efectos visuales compartidos (destellos, brillos, entradas, chispas).
   Todo es decorativo: si algo falla o el usuario prefiere menos movimiento, la página funciona igual. */
(function () {
  "use strict";
  const reducir = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const tactil = window.matchMedia && window.matchMedia("(hover: none)").matches;
  // Modo liviano (panel): fondo quieto, sin destellos ni luz que sigue al puntero
  const liviano = document.documentElement.classList.contains("liviano");

  // ---------- Fondo vivo ----------
  function montarFondo() {
    if (document.querySelector(".fondo-vivo")) return;
    const f = document.createElement("div");
    f.className = "fondo-vivo";
    f.setAttribute("aria-hidden", "true");
    f.innerHTML = '<span class="blob blob--1"></span><span class="blob blob--2"></span><span class="blob blob--3"></span><span class="blob blob--4"></span><canvas id="destellos"></canvas>';
    document.body.prepend(f);
    if (!reducir && !liviano) destellos(f.querySelector("canvas"));
  }

  // Estrellitas de 4 puntas como las del logo
  function destellos(canvas) {
    const ctx = canvas.getContext("2d");
    let w, h, dpr, estrellas = [];
    function medir() {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = canvas.clientWidth; h = canvas.clientHeight;
      canvas.width = w * dpr; canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const n = Math.round(Math.min(70, (w * h) / 22000));
      estrellas = Array.from({ length: n }, nueva);
    }
    function nueva() {
      return {
        x: Math.random() * w, y: Math.random() * h,
        r: 1.5 + Math.random() * (Math.random() < .15 ? 9 : 4),
        fase: Math.random() * Math.PI * 2,
        vel: .6 + Math.random() * 1.6,
        sube: .05 + Math.random() * .2,
        tinte: Math.random() < .2 ? "255,190,140" : (Math.random() < .5 ? "190,225,255" : "255,255,255"),
      };
    }
    function estrella(x, y, r, a, tinte) {
      const g = ctx.createRadialGradient(x, y, 0, x, y, r * 2.2);
      g.addColorStop(0, `rgba(${tinte},${a * .9})`);
      g.addColorStop(1, `rgba(${tinte},0)`);
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(x, y, r * 2.2, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = `rgba(255,255,255,${a})`;
      ctx.beginPath();
      ctx.moveTo(x, y - r * 2); ctx.quadraticCurveTo(x, y, x + r * 2, y);
      ctx.quadraticCurveTo(x, y, x, y + r * 2); ctx.quadraticCurveTo(x, y, x - r * 2, y);
      ctx.quadraticCurveTo(x, y, x, y - r * 2);
      ctx.fill();
    }
    let ultimo = 0;
    function cuadro(t) {
      requestAnimationFrame(cuadro);
      if (document.hidden || t - ultimo < 33) return; // ~30 fps alcanza
      const dt = (t - ultimo) / 1000; ultimo = t;
      ctx.clearRect(0, 0, w, h);
      for (const s of estrellas) {
        s.fase += s.vel * dt;
        s.y -= s.sube;
        if (s.y < -20) { Object.assign(s, nueva(), { y: h + 10 }); }
        const a = Math.pow(Math.max(0, Math.sin(s.fase)), 3);
        if (a > .02) estrella(s.x, s.y, s.r, a, s.tinte);
      }
    }
    medir();
    window.addEventListener("resize", () => { clearTimeout(medir._t); medir._t = setTimeout(medir, 200); });
    requestAnimationFrame(cuadro);
  }

  // ---------- Luz que sigue al puntero sobre el vidrio ----------
  if (!tactil && !liviano) {
    document.addEventListener("pointermove", (e) => {
      const el = e.target.closest && e.target.closest(".glass, .card");
      if (!el) return;
      const r = el.getBoundingClientRect();
      el.style.setProperty("--mx", `${e.clientX - r.left}px`);
      el.style.setProperty("--my", `${e.clientY - r.top}px`);
    }, { passive: true });
  }

  // ---------- Onda al hacer clic en botones ----------
  document.addEventListener("pointerdown", (e) => {
    if (reducir) return;
    const b = e.target.closest && e.target.closest("button, .b, .btn-mas");
    if (!b || b.disabled) return;
    const r = b.getBoundingClientRect();
    const d = Math.max(r.width, r.height);
    const o = document.createElement("span");
    o.className = "onda";
    o.style.cssText = `width:${d}px;height:${d}px;left:${e.clientX - r.left - d / 2}px;top:${e.clientY - r.top - d / 2}px`;
    if (getComputedStyle(b).position === "static") b.style.position = "relative";
    if (getComputedStyle(b).overflow !== "hidden") b.style.overflow = "hidden";
    b.appendChild(o);
    setTimeout(() => o.remove(), 650);
  });

  // ---------- Chispas ----------
  function chispas(x, y, n = 14) {
    if (reducir) return;
    for (let i = 0; i < n; i++) {
      const c = document.createElement("span");
      c.className = "chispa";
      const ang = (Math.PI * 2 * i) / n + Math.random() * .4;
      const dist = 30 + Math.random() * 50;
      c.style.left = x - 5 + "px"; c.style.top = y - 5 + "px";
      c.style.setProperty("--dx", Math.cos(ang) * dist + "px");
      c.style.setProperty("--dy", Math.sin(ang) * dist + "px");
      document.body.appendChild(c);
      setTimeout(() => c.remove(), 850);
    }
  }

  // ---------- Producto que vuela al carrito ----------
  function volar(desde, hasta, alLlegar) {
    if (reducir || !desde || !hasta) { if (alLlegar) alLlegar(); return; }
    const a = desde.getBoundingClientRect(), b = hasta.getBoundingClientRect();
    const clon = desde.cloneNode(true);
    const tam = Math.min(a.width, a.height, 140);
    Object.assign(clon.style, {
      position: "fixed", left: a.left + a.width / 2 - tam / 2 + "px", top: a.top + a.height / 2 - tam / 2 + "px",
      width: tam + "px", height: tam + "px", margin: 0, zIndex: 998, pointerEvents: "none",
      borderRadius: "18px", overflow: "hidden", boxShadow: "0 10px 40px rgba(234,98,34,.6)", background: "#fff",
    });
    document.body.appendChild(clon);
    const dx = b.left + b.width / 2 - (a.left + a.width / 2);
    const dy = b.top + b.height / 2 - (a.top + a.height / 2);
    const anim = clon.animate([
      { transform: "translate(0,0) scale(1) rotate(0)", opacity: 1 },
      { transform: `translate(${dx * .5}px, ${dy * .5 - 80}px) scale(.6) rotate(-12deg)`, opacity: .95, offset: .5 },
      { transform: `translate(${dx}px, ${dy}px) scale(.12) rotate(10deg)`, opacity: .4 },
    ], { duration: 750, easing: "cubic-bezier(.5,0,.3,1)" });
    anim.onfinish = () => {
      clon.remove();
      chispas(b.left + b.width / 2, b.top + b.height / 2);
      hasta.classList.remove("rebotar"); void hasta.offsetWidth; hasta.classList.add("rebotar");
      if (alLlegar) alLlegar();
    };
  }

  // ---------- Entradas al hacer scroll ----------
  const io = "IntersectionObserver" in window && !reducir
    ? new IntersectionObserver((entradas) => {
        for (const en of entradas) if (en.isIntersecting) { en.target.classList.add("visto"); io.unobserve(en.target); }
      }, { threshold: .12 })
    : null;
  function revelar(raiz = document) {
    raiz.querySelectorAll(".revelar:not(.visto)").forEach((el) => (io ? io.observe(el) : el.classList.add("visto")));
  }

  window.Efectos = { chispas, volar, revelar, reducir };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => { montarFondo(); revelar(); });
  else { montarFondo(); revelar(); }
})();
