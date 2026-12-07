(function () {
  "use strict";

  const $ = (sel) => document.querySelector(sel);
  const CLAVE_CARRITO = "carrito_mayorista_v2";
  const CLAVE_BORRADOR = "catalogo_borrador_v1"; // lo escribe admin.html (vista previa)
  const POR_PAGINA = 40;

  // ---------- Datos ----------
  let DATA = window.CATALOGO;
  const esPreview = new URLSearchParams(location.search).has("preview");
  if (esPreview) {
    try {
      const b = JSON.parse(localStorage.getItem(CLAVE_BORRADOR));
      if (b && b.productos) { DATA = b; $("#preview-banner").hidden = false; }
    } catch (e) { /* sin borrador */ }
  }
  const CONFIG = DATA.config;
  const CATEGORIAS = DATA.categorias;

  // Solo productos visibles con al menos una variante con stock
  const PRODUCTOS = DATA.productos
    .filter((p) => p.visible !== false)
    .map((p) => ({ ...p, variantes: p.variantes.filter((v) => v.stock == null || v.stock > 0) }))
    .filter((p) => p.variantes.length);

  const fmt = new Intl.NumberFormat("es-AR", { style: "currency", currency: CONFIG.moneda || "ARS", minimumFractionDigits: 0, maximumFractionDigits: 2 });
  const fmt2 = new Intl.NumberFormat("es-AR", { style: "currency", currency: CONFIG.moneda || "ARS", minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const precio = (n) => { const r = Math.round(n * 100) / 100; return (r % 1 ? fmt2 : fmt).format(r); };
  // Precio de una variante (o el general del producto en catálogos viejos)
  const precioDe = (p, v) => {
    const x = v && v.precio != null ? v.precio : p.precio;
    return typeof x === "number" && x > 0 ? x : null;
  };

  const porCodigo = {};
  PRODUCTOS.forEach((p) => p.variantes.forEach((v) => (porCodigo[v.codigo] = { p, v })));
  const categoriaPorId = Object.fromEntries(CATEGORIAS.map((c) => [c.id, c]));

  let categoriaActiva = "todas";
  let textoBusqueda = "";
  let mostrando = POR_PAGINA;
  let carrito = cargarCarrito(); // { codigo: cantidad }

  // ---------- Datos de la empresa ----------
  document.title = `${CONFIG.nombreEmpresa} | Catálogo mayorista`;
  $("#nombre-empresa").textContent = CONFIG.nombreEmpresa;
  $("#eslogan").textContent = CONFIG.eslogan || "";
  $("#pie-nombre").textContent = CONFIG.nombreEmpresa;
  if ($("#hero-n")) $("#hero-n").textContent = PRODUCTOS.length;
  $("#pie-direccion").textContent = CONFIG.direccion ? "📍 " + CONFIG.direccion : "";
  $("#pie-horario").textContent = CONFIG.horario ? "🕘 " + CONFIG.horario : "";
  const waBase = `https://wa.me/${String(CONFIG.whatsapp).replace(/\D/g, "")}`;
  $("#pie-whatsapp").href = waBase;
  $("#wa-flotante").href = waBase + "?text=" + encodeURIComponent(`Hola ${CONFIG.nombreEmpresa}! Quería hacer una consulta.`);
  if (CONFIG.instagram) { $("#pie-instagram").href = CONFIG.instagram; $("#pie-instagram").hidden = false; }

  // ---------- Utilidades ----------
  function escapar(txt) {
    return String(txt == null ? "" : txt).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function normalizar(txt) {
    return String(txt).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  }
  const minimo = (p) => Math.max(1, p.minimo || 1);

  function iconoDe(p) {
    const cat = categoriaPorId[p.categoria];
    return cat ? cat.icono : "📦";
  }
  function imagenHTML(p) {
    if (p.imagen) {
      return `<img src="${escapar(p.imagen)}" alt="${escapar(p.nombre)}" loading="lazy" data-icono="${escapar(iconoDe(p))}">`;
    }
    return `<span class="placeholder">${iconoDe(p)}</span>`;
  }
  // Si una imagen falla, mostrar el ícono de la categoría
  document.addEventListener("error", (e) => {
    const img = e.target;
    if (img.tagName === "IMG" && img.dataset.icono) {
      const s = document.createElement("span");
      s.className = "placeholder";
      s.textContent = img.dataset.icono;
      img.replaceWith(s);
    }
  }, true);

  function toast(msg) {
    const t = $("#toast");
    t.textContent = msg;
    t.classList.add("visible");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => t.classList.remove("visible"), 1800);
  }

  function nombreConModelo(p, v) {
    return v.modelo ? `${p.nombre} — ${v.modelo}` : p.nombre;
  }

  // ---------- Categorías ----------
  function renderCategorias() {
    const conteo = {};
    PRODUCTOS.forEach((p) => (conteo[p.categoria] = (conteo[p.categoria] || 0) + 1));
    const chips = [{ id: "todas", nombre: "Todas", icono: "✨" }, ...CATEGORIAS.filter((c) => conteo[c.id])];
    $("#categorias").innerHTML = chips
      .map((c) => `<button class="chip ${c.id === categoriaActiva ? "activa" : ""}" data-cat="${escapar(c.id)}">
          ${c.icono} ${escapar(c.nombre)}
          <span class="chip__n">${c.id === "todas" ? PRODUCTOS.length : conteo[c.id]}</span>
        </button>`)
      .join("");
    $("#menu-cat-lista").innerHTML = chips
      .map((c, i) => `<button class="menu-cat__item ${c.id === categoriaActiva ? "activa" : ""}" data-cat="${escapar(c.id)}" style="--i:${i}">
          <span class="menu-cat__ico">${c.icono}</span>
          <span class="menu-cat__nom">${escapar(c.nombre)}</span>
          <span class="chip__n">${c.id === "todas" ? PRODUCTOS.length : conteo[c.id]}</span>
        </button>`)
      .join("");
  }

  function elegirCategoria(id) {
    categoriaActiva = id;
    mostrando = POR_PAGINA;
    renderCategorias();
    renderProductos();
  }
  $("#categorias").addEventListener("click", (e) => {
    const b = e.target.closest(".chip");
    if (b) elegirCategoria(b.dataset.cat);
  });

  // ---------- Menú de categorías (3 rayitas) ----------
  function abrirMenu() {
    $("#menu-cat").classList.add("abierto");
    $("#menu-cat").setAttribute("aria-hidden", "false");
    $("#abrir-menu").setAttribute("aria-expanded", "true");
    $("#overlay").hidden = false;
    document.body.classList.add("sin-scroll");
  }
  function cerrarMenu() {
    if (!$("#menu-cat").classList.contains("abierto")) return;
    $("#menu-cat").classList.remove("abierto");
    $("#menu-cat").setAttribute("aria-hidden", "true");
    $("#abrir-menu").setAttribute("aria-expanded", "false");
    if (!$("#carrito").classList.contains("abierto")) {
      $("#overlay").hidden = true;
      document.body.classList.remove("sin-scroll");
    }
  }
  $("#abrir-menu").addEventListener("click", abrirMenu);
  $("#cerrar-menu").addEventListener("click", cerrarMenu);
  $("#menu-cat-lista").addEventListener("click", (e) => {
    const b = e.target.closest(".menu-cat__item");
    if (!b) return;
    elegirCategoria(b.dataset.cat);
    cerrarMenu();
    const destino = $("#resultado").getBoundingClientRect().top + window.scrollY - 90;
    window.scrollTo({ top: Math.max(0, destino), behavior: "smooth" });
  });

  let tBusqueda;
  $("#buscar").addEventListener("input", (e) => {
    clearTimeout(tBusqueda);
    tBusqueda = setTimeout(() => {
      textoBusqueda = normalizar(e.target.value.trim());
      mostrando = POR_PAGINA;
      renderProductos();
    }, 150);
  });

  // ---------- Productos ----------
  const ordenCat = Object.fromEntries(CATEGORIAS.map((c, i) => [c.id, i]));
  const textoBuscable = new Map(PRODUCTOS.map((p) => [p, normalizar(
    [p.nombre, p.descripcion, CATEGORIAS.find((c) => c.id === p.categoria)?.nombre, ...p.variantes.map((v) => v.modelo + " " + v.codigo)].join(" "))]));

  function filtrados() {
    const palabras = textoBusqueda.split(/\s+/).filter(Boolean);
    return PRODUCTOS
      .filter((p) => {
        if (categoriaActiva !== "todas" && p.categoria !== categoriaActiva) return false;
        if (!palabras.length) return true;
        const t = textoBuscable.get(p);
        return palabras.every((w) => t.includes(w));
      })
      .sort((a, b) => (b.destacado === true) - (a.destacado === true) || (ordenCat[a.categoria] ?? 99) - (ordenCat[b.categoria] ?? 99));
  }

  // Si la búsqueda nombra un modelo, preseleccionarlo
  function varianteSugerida(p) {
    if (!textoBusqueda || p.variantes.length < 2) return p.variantes[0];
    const palabras = textoBusqueda.split(/\s+/);
    let mejor = p.variantes[0], puntos = 0;
    for (const v of p.variantes) {
      const t = normalizar(v.modelo + " " + v.codigo);
      const n = palabras.filter((w) => t.includes(w)).length;
      if (n > puntos) { puntos = n; mejor = v; }
    }
    return mejor;
  }

  function precioHTML(p, v) {
    const pr = precioDe(p, v);
    return pr
      ? `<div class="card__precio"><strong>${precio(pr)}</strong><span>c/u</span></div>`
      : `<div class="card__precio card__precio--consultar"><strong>Consultar precio</strong></div>`;
  }

  function cardHTML(p, i, desde) {
    const min = minimo(p);
    const cat = categoriaPorId[p.categoria];
    const enCarrito = p.variantes.reduce((s, v) => s + (carrito[v.codigo] || 0), 0);
    const sel = varianteSugerida(p);
    const selector = p.variantes.length > 1
      ? `<label class="card__modelo"><span>Modelo</span>
          <select aria-label="Modelo">${p.variantes.map((v) =>
            `<option value="${escapar(v.codigo)}" ${v === sel ? "selected" : ""}>${escapar(v.modelo)}${CONFIG.mostrarStock && v.stock != null ? ` (${v.stock})` : ""}</option>`).join("")}
          </select></label>`
      : "";
    const stockTxt = CONFIG.mostrarStock && p.variantes.length === 1 && p.variantes[0].stock != null
      ? ` · Stock: ${p.variantes[0].stock}` : "";
    const anim = i >= desde ? ` anim" style="--i:${Math.min(i - desde, 16)}` : "";
    return `<article class="card${anim}" data-id="${escapar(p.id)}" data-codigo="${escapar(sel.codigo)}">
      <div class="card__img">
        ${imagenHTML(p)}
        ${p.destacado ? '<span class="etiqueta etiqueta--dest">⭐ Destacado</span>' : ""}
        ${enCarrito ? `<span class="etiqueta etiqueta--ok">${enCarrito} en pedido</span>` : ""}
      </div>
      <div class="card__body">
        <span class="card__cat">${cat ? escapar(cat.nombre) : ""}</span>
        <h3>${escapar(p.nombre)}</h3>
        <small class="card__cod">Cód. ${escapar(sel.codigo)}</small>
        ${p.descripcion ? `<p class="card__desc">${escapar(p.descripcion)}</p>` : '<p class="card__desc"></p>'}
        ${selector}
        ${precioHTML(p, sel)}
        <small class="card__min">${min > 1 ? `Mínimo ${min} u.` : "&nbsp;"}${stockTxt}</small>
        <div class="card__acciones">
          <div class="cantidad">
            <button data-accion="menos" aria-label="Menos">−</button>
            <input type="number" min="${min}" step="1" value="${min}" aria-label="Cantidad">
            <button data-accion="mas" aria-label="Más">+</button>
          </div>
          <button class="btn" data-accion="agregar">Agregar</button>
        </div>
      </div>
    </article>`;
  }

  function renderProductos(desde = 0) {
    const lista = filtrados();
    const catSel = categoriaPorId[categoriaActiva];
    $("#resultado").textContent = lista.length
      ? `${catSel ? `${catSel.icono} ${catSel.nombre} · ` : ""}${lista.length} producto${lista.length === 1 ? "" : "s"}`
      : "No encontramos productos con esa búsqueda. Probá con otra palabra o escribinos por WhatsApp.";
    $("#grilla").innerHTML = lista.slice(0, mostrando).map((p, i) => cardHTML(p, i, desde)).join("");
    $("#ver-mas").hidden = lista.length <= mostrando;
    $("#ver-mas").textContent = `Ver más productos (${lista.length - mostrando} restantes)`;
  }

  $("#ver-mas").addEventListener("click", () => {
    const antes = mostrando;
    mostrando += POR_PAGINA;
    renderProductos(antes);
  });

  $("#grilla").addEventListener("change", (e) => {
    if (e.target.matches(".card select")) {
      const card = e.target.closest(".card");
      card.dataset.codigo = e.target.value;
      const { p, v } = porCodigo[e.target.value];
      card.querySelector(".card__precio").outerHTML = precioHTML(p, v);
      card.querySelector(".card__cod").textContent = `Cód. ${v.codigo}`;
    }
  });

  $("#grilla").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-accion]");
    if (!b) return;
    const card = b.closest(".card");
    const { p, v } = porCodigo[card.dataset.codigo];
    const input = card.querySelector("input");
    const min = minimo(p);
    let val = parseInt(input.value, 10) || min;

    if (b.dataset.accion === "mas") input.value = val + 1;
    if (b.dataset.accion === "menos") input.value = Math.max(min, val - 1);
    if (b.dataset.accion === "agregar") {
      val = Math.max(min, val);
      carrito[v.codigo] = (carrito[v.codigo] || 0) + val;
      guardarCarrito();
      const etiqueta = card.querySelector(".etiqueta--ok");
      const total = p.variantes.reduce((s, x) => s + (carrito[x.codigo] || 0), 0);
      if (etiqueta) etiqueta.textContent = `${total} en pedido`;
      else card.querySelector(".card__img").insertAdjacentHTML("beforeend", `<span class="etiqueta etiqueta--ok">${total} en pedido</span>`);
      input.value = min;
      toast(`✔ ${val} × ${nombreConModelo(p, v)}`);
      if (window.Efectos) {
        const r = b.getBoundingClientRect();
        Efectos.chispas(r.left + r.width / 2, r.top + r.height / 2, 10);
        Efectos.volar(card.querySelector(".card__img img, .card__img .placeholder"), $("#abrir-carrito"));
      }
    }
  });

  // ---------- Carrito ----------
  function cargarCarrito() {
    try {
      const data = JSON.parse(localStorage.getItem(CLAVE_CARRITO)) || {};
      return Object.fromEntries(Object.entries(data).filter(([c, q]) => porCodigo[c] && q > 0));
    } catch (e) { return {}; }
  }
  function guardarCarrito() {
    localStorage.setItem(CLAVE_CARRITO, JSON.stringify(carrito));
    renderCarrito();
  }
  const itemsCarrito = () => Object.entries(carrito).map(([codigo, cant]) => ({ ...porCodigo[codigo], cant }));
  const totalCarrito = () => itemsCarrito().reduce((s, { p, v, cant }) => s + (precioDe(p, v) || 0) * cant, 0);

  function renderCarrito() {
    const items = itemsCarrito();
    const unidades = items.reduce((s, i) => s + i.cant, 0);
    $("#badge").textContent = unidades;
    $("#badge").classList.toggle("vacio", unidades === 0);

    $("#carrito-items").innerHTML = items.length
      ? items.map(({ p, v, cant }) => `<div class="item" data-codigo="${escapar(v.codigo)}">
            <div class="item__img">${imagenHTML(p)}</div>
            <div class="item__info">
              <strong>${escapar(p.nombre)}</strong>
              <small>${v.modelo ? escapar(v.modelo) + " · " : ""}${precioDe(p, v) ? precio(precioDe(p, v)) + " c/u" : "Precio a consultar"}</small>
              <div class="cantidad cantidad--chica">
                <button data-accion="menos" aria-label="Menos">−</button>
                <input type="number" min="${minimo(p)}" value="${cant}" aria-label="Cantidad">
                <button data-accion="mas" aria-label="Más">+</button>
              </div>
            </div>
            <div class="item__der">
              <strong>${precioDe(p, v) ? precio(precioDe(p, v) * cant) : "—"}</strong>
              <button class="btn-link" data-accion="quitar">Quitar</button>
            </div>
          </div>`).join("")
      : `<div class="vacio-msg">🛒<p>Tu pedido está vacío.<br>Agregá productos del catálogo.</p></div>`;

    const total = totalCarrito();
    $("#total").textContent = precio(total);
    $("#nota-precio").hidden = !items.some(({ p, v }) => !precioDe(p, v));
    const faltaMinimo = CONFIG.compraMinima > 0 && total < CONFIG.compraMinima;
    $("#aviso-minimo").hidden = !faltaMinimo || !items.length;
    $("#aviso-minimo").textContent = `La compra mínima es de ${precio(CONFIG.compraMinima)}. Te faltan ${precio(CONFIG.compraMinima - total)}.`;
    $("#enviar-whatsapp").disabled = !items.length || faltaMinimo;
  }

  function cambiarCantidad(codigo, nueva) {
    const { p } = porCodigo[codigo];
    if (nueva < minimo(p)) delete carrito[codigo];
    else carrito[codigo] = nueva;
    guardarCarrito();
    renderProductos(Infinity);
  }

  $("#carrito-items").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-accion]");
    if (!b) return;
    const codigo = b.closest(".item").dataset.codigo;
    const actual = carrito[codigo];
    if (b.dataset.accion === "mas") cambiarCantidad(codigo, actual + 1);
    if (b.dataset.accion === "menos") cambiarCantidad(codigo, actual - 1);
    if (b.dataset.accion === "quitar") cambiarCantidad(codigo, 0);
  });
  $("#carrito-items").addEventListener("change", (e) => {
    if (!e.target.matches("input")) return;
    const codigo = e.target.closest(".item").dataset.codigo;
    const val = parseInt(e.target.value, 10) || 0;
    cambiarCantidad(codigo, val > 0 ? Math.max(minimo(porCodigo[codigo].p), val) : 0);
  });

  $("#vaciar").addEventListener("click", () => {
    if (!Object.keys(carrito).length) return;
    if (confirm("¿Vaciar todo el pedido?")) { carrito = {}; guardarCarrito(); renderProductos(Infinity); }
  });

  function abrirCarrito() {
    $("#carrito").classList.add("abierto");
    $("#carrito").setAttribute("aria-hidden", "false");
    $("#overlay").hidden = false;
    document.body.classList.add("sin-scroll");
  }
  function cerrarCarrito() {
    $("#carrito").classList.remove("abierto");
    $("#carrito").setAttribute("aria-hidden", "true");
    $("#overlay").hidden = true;
    document.body.classList.remove("sin-scroll");
  }
  $("#abrir-carrito").addEventListener("click", abrirCarrito);
  $("#cerrar-carrito").addEventListener("click", cerrarCarrito);
  $("#overlay").addEventListener("click", () => { cerrarCarrito(); cerrarMenu(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") { cerrarCarrito(); cerrarMenu(); } });

  // ---------- Enviar a WhatsApp ----------
  $("#enviar-whatsapp").addEventListener("click", () => {
    const items = itemsCarrito();
    if (!items.length) return;
    const nombre = $("#cliente-nombre").value.trim();
    const nota = $("#cliente-nota").value.trim();
    const sinPrecio = items.some(({ p, v }) => !precioDe(p, v));

    const lineas = [
      `Hola ${CONFIG.nombreEmpresa}! Quiero hacer este pedido:`,
      "",
      ...items.map(({ p, v, cant }) =>
        `• ${cant} x ${nombreConModelo(p, v)} [cód. ${v.codigo}] — ` +
        (precioDe(p, v) ? `${precio(precioDe(p, v))} c/u = ${precio(precioDe(p, v) * cant)}` : "precio a confirmar")),
      "",
      `*Total estimado: ${precio(totalCarrito())}*` + (sinPrecio ? " (+ productos a confirmar precio)" : ""),
    ];
    if (nombre) lineas.push("", `Nombre / comercio: ${nombre}`);
    if (nota) lineas.push(`Aclaraciones: ${nota}`);

    window.open(`${waBase}?text=${encodeURIComponent(lineas.join("\n"))}`, "_blank", "noopener");
  });

  // ---------- Inicio ----------
  renderCategorias();
  renderProductos();
  renderCarrito();
})();
