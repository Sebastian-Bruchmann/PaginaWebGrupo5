(function () {
  "use strict";

  const $ = (sel) => document.querySelector(sel);
  const CLAVE_CARRITO = "carrito_mayorista_v1";

  const fmt = new Intl.NumberFormat(CONFIG.locale, {
    style: "currency",
    currency: CONFIG.moneda,
    maximumFractionDigits: 0,
  });
  const precio = (n) => fmt.format(n);

  const productosPorId = Object.fromEntries(PRODUCTOS.map((p) => [p.id, p]));
  const categoriaPorId = Object.fromEntries(CATEGORIAS.map((c) => [c.id, c]));

  let categoriaActiva = "todas";
  let textoBusqueda = "";
  let carrito = cargarCarrito(); // { id: cantidad }

  // ---------- Datos de la empresa ----------
  document.title = `${CONFIG.nombreEmpresa} | Catálogo mayorista`;
  $("#nombre-empresa").textContent = CONFIG.nombreEmpresa;
  $("#eslogan").textContent = CONFIG.eslogan;
  $("#pie-nombre").textContent = CONFIG.nombreEmpresa;
  $("#pie-direccion").textContent = CONFIG.direccion ? "📍 " + CONFIG.direccion : "";
  $("#pie-horario").textContent = CONFIG.horario ? "🕘 " + CONFIG.horario : "";
  const waBase = `https://wa.me/${CONFIG.whatsapp}`;
  $("#pie-whatsapp").href = waBase;
  $("#wa-flotante").href = waBase + "?text=" + encodeURIComponent("Hola! Quería hacer una consulta.");
  if (CONFIG.instagram) {
    $("#pie-instagram").href = CONFIG.instagram;
    $("#pie-instagram").hidden = false;
  }

  // ---------- Utilidades ----------
  function escapar(txt) {
    return String(txt).replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    }[c]));
  }

  function normalizar(txt) {
    return String(txt).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  }

  function minimo(p) {
    return Math.max(1, p.minimo || 1);
  }

  function imagenHTML(p) {
    const cat = categoriaPorId[p.categoria];
    const icono = cat ? cat.icono : "📦";
    if (p.imagen) {
      return `<img src="${escapar(p.imagen)}" alt="${escapar(p.nombre)}" loading="lazy"
        onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'placeholder',textContent:'${icono}'}))">`;
    }
    return `<span class="placeholder">${icono}</span>`;
  }

  function toast(msg) {
    const t = $("#toast");
    t.textContent = msg;
    t.classList.add("visible");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => t.classList.remove("visible"), 1800);
  }

  // ---------- Categorías ----------
  function renderCategorias() {
    const conteo = {};
    PRODUCTOS.forEach((p) => (conteo[p.categoria] = (conteo[p.categoria] || 0) + 1));
    const chips = [{ id: "todas", nombre: "Todas", icono: "✨" }, ...CATEGORIAS.filter((c) => conteo[c.id])];
    $("#categorias").innerHTML = chips
      .map((c) => `<button class="chip ${c.id === categoriaActiva ? "activa" : ""}" data-cat="${c.id}">
          ${c.icono} ${escapar(c.nombre)}
          <span class="chip__n">${c.id === "todas" ? PRODUCTOS.length : conteo[c.id]}</span>
        </button>`)
      .join("");
  }

  $("#categorias").addEventListener("click", (e) => {
    const b = e.target.closest(".chip");
    if (!b) return;
    categoriaActiva = b.dataset.cat;
    renderCategorias();
    renderProductos();
  });

  $("#buscar").addEventListener("input", (e) => {
    textoBusqueda = normalizar(e.target.value.trim());
    renderProductos();
  });

  // ---------- Productos ----------
  function filtrados() {
    return PRODUCTOS.filter((p) => {
      if (categoriaActiva !== "todas" && p.categoria !== categoriaActiva) return false;
      if (!textoBusqueda) return true;
      return normalizar(`${p.nombre} ${p.descripcion} ${p.id}`).includes(textoBusqueda);
    });
  }

  function renderProductos() {
    const lista = filtrados();
    $("#resultado").textContent = lista.length
      ? `${lista.length} producto${lista.length === 1 ? "" : "s"}`
      : "No encontramos productos con esa búsqueda.";

    $("#grilla").innerHTML = lista
      .map((p) => {
        const min = minimo(p);
        const cat = categoriaPorId[p.categoria];
        const enCarrito = carrito[p.id] || 0;
        return `<article class="card ${p.stock === false ? "sin-stock" : ""}" data-id="${escapar(p.id)}">
          <div class="card__img">
            ${imagenHTML(p)}
            ${p.stock === false ? '<span class="etiqueta">Sin stock</span>' : ""}
            ${enCarrito ? `<span class="etiqueta etiqueta--ok">${enCarrito} en pedido</span>` : ""}
          </div>
          <div class="card__body">
            <span class="card__cat">${cat ? escapar(cat.nombre) : ""} · ${escapar(p.id)}</span>
            <h3>${escapar(p.nombre)}</h3>
            <p class="card__desc">${escapar(p.descripcion || "")}</p>
            <div class="card__precio">
              <strong>${precio(p.precio)}</strong><span>c/u</span>
            </div>
            <small class="card__min">Mínimo ${min} u.</small>
            ${p.stock === false
              ? `<button class="btn btn--off" disabled>Sin stock</button>`
              : `<div class="card__acciones">
                  <div class="cantidad">
                    <button data-accion="menos" aria-label="Menos">−</button>
                    <input type="number" min="${min}" step="1" value="${min}" aria-label="Cantidad">
                    <button data-accion="mas" aria-label="Más">+</button>
                  </div>
                  <button class="btn" data-accion="agregar">Agregar</button>
                </div>`}
          </div>
        </article>`;
      })
      .join("");
  }

  $("#grilla").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-accion]");
    if (!b) return;
    const card = b.closest(".card");
    const p = productosPorId[card.dataset.id];
    const input = card.querySelector("input");
    const min = minimo(p);
    let val = parseInt(input.value, 10) || min;

    if (b.dataset.accion === "mas") input.value = val + 1;
    if (b.dataset.accion === "menos") input.value = Math.max(min, val - 1);
    if (b.dataset.accion === "agregar") {
      val = Math.max(min, val);
      carrito[p.id] = (carrito[p.id] || 0) + val;
      guardarCarrito();
      renderProductos();
      toast(`✔ ${val} × ${p.nombre} agregado`);
    }
  });

  // ---------- Carrito ----------
  function cargarCarrito() {
    try {
      const data = JSON.parse(localStorage.getItem(CLAVE_CARRITO)) || {};
      // Quitar productos que ya no existen
      return Object.fromEntries(Object.entries(data).filter(([id, q]) => productosPorId[id] && q > 0));
    } catch {
      return {};
    }
  }

  function guardarCarrito() {
    localStorage.setItem(CLAVE_CARRITO, JSON.stringify(carrito));
    renderCarrito();
  }

  function itemsCarrito() {
    return Object.entries(carrito).map(([id, cant]) => ({ p: productosPorId[id], cant }));
  }

  function totalCarrito() {
    return itemsCarrito().reduce((s, { p, cant }) => s + p.precio * cant, 0);
  }

  function renderCarrito() {
    const items = itemsCarrito();
    const unidades = items.reduce((s, i) => s + i.cant, 0);
    $("#badge").textContent = unidades;
    $("#badge").classList.toggle("vacio", unidades === 0);

    $("#carrito-items").innerHTML = items.length
      ? items.map(({ p, cant }) => `<div class="item" data-id="${escapar(p.id)}">
            <div class="item__img">${imagenHTML(p)}</div>
            <div class="item__info">
              <strong>${escapar(p.nombre)}</strong>
              <small>${escapar(p.id)} · ${precio(p.precio)} c/u · mín. ${minimo(p)}</small>
              <div class="cantidad cantidad--chica">
                <button data-accion="menos" aria-label="Menos">−</button>
                <input type="number" min="${minimo(p)}" value="${cant}" aria-label="Cantidad">
                <button data-accion="mas" aria-label="Más">+</button>
              </div>
            </div>
            <div class="item__der">
              <strong>${precio(p.precio * cant)}</strong>
              <button class="btn-link" data-accion="quitar">Quitar</button>
            </div>
          </div>`).join("")
      : `<div class="vacio-msg">🛒<p>Tu pedido está vacío.<br>Agregá productos del catálogo.</p></div>`;

    const total = totalCarrito();
    $("#total").textContent = precio(total);

    const faltaMinimo = CONFIG.compraMinima > 0 && total < CONFIG.compraMinima;
    $("#aviso-minimo").hidden = !faltaMinimo || !items.length;
    $("#aviso-minimo").textContent = `La compra mínima es de ${precio(CONFIG.compraMinima)}. Te faltan ${precio(CONFIG.compraMinima - total)}.`;
    $("#enviar-whatsapp").disabled = !items.length || faltaMinimo;
  }

  function cambiarCantidad(id, nueva) {
    const p = productosPorId[id];
    const min = minimo(p);
    if (nueva < min) {
      delete carrito[id];
    } else {
      carrito[id] = nueva;
    }
    guardarCarrito();
    renderProductos();
  }

  $("#carrito-items").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-accion]");
    if (!b) return;
    const id = b.closest(".item").dataset.id;
    const actual = carrito[id];
    if (b.dataset.accion === "mas") cambiarCantidad(id, actual + 1);
    if (b.dataset.accion === "menos") cambiarCantidad(id, actual - 1);
    if (b.dataset.accion === "quitar") cambiarCantidad(id, 0);
  });

  $("#carrito-items").addEventListener("change", (e) => {
    if (e.target.matches("input")) {
      const id = e.target.closest(".item").dataset.id;
      const val = parseInt(e.target.value, 10) || 0;
      const min = minimo(productosPorId[id]);
      cambiarCantidad(id, val > 0 ? Math.max(min, val) : 0);
    }
  });

  $("#vaciar").addEventListener("click", () => {
    if (!Object.keys(carrito).length) return;
    if (confirm("¿Vaciar todo el pedido?")) {
      carrito = {};
      guardarCarrito();
      renderProductos();
    }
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
  $("#overlay").addEventListener("click", cerrarCarrito);
  document.addEventListener("keydown", (e) => e.key === "Escape" && cerrarCarrito());

  // ---------- Enviar a WhatsApp ----------
  $("#enviar-whatsapp").addEventListener("click", () => {
    const items = itemsCarrito();
    if (!items.length) return;
    const nombre = $("#cliente-nombre").value.trim();
    const nota = $("#cliente-nota").value.trim();

    const lineas = [
      `Hola ${CONFIG.nombreEmpresa}! Quiero hacer este pedido:`,
      "",
      ...items.map(({ p, cant }) =>
        `• ${cant} x ${p.nombre} (${p.id}) — ${precio(p.precio)} c/u = ${precio(p.precio * cant)}`),
      "",
      `*Total estimado: ${precio(totalCarrito())}*`,
    ];
    if (nombre) lineas.push("", `Nombre / comercio: ${nombre}`);
    if (nota) lineas.push(`Aclaraciones: ${nota}`);

    const url = `${waBase}?text=${encodeURIComponent(lineas.join("\n"))}`;
    window.open(url, "_blank", "noopener");
  });

  // ---------- Inicio ----------
  renderCategorias();
  renderProductos();
  renderCarrito();
})();
