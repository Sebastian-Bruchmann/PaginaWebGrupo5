(function () {
  "use strict";

  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const U = window.CatalogoUtils;

  const CLAVE_BORRADOR = "catalogo_borrador_v1";
  const CLAVE_META = "catalogo_borrador_meta_v1";
  const CLAVE_TOKEN = "catalogo_github_token";
  const RUTA_CATALOGO = "data/catalogo.js";
  const RUTA_IMAGENES = "img/productos/";

  let datos;              // catálogo que se está editando
  let baseSha = null;     // sha del catalogo.js publicado sobre el que se edita
  let sucio = false;      // hay cambios sin publicar
  const imagenesLocales = {}; // ruta -> dataURL (para ver fotos recién subidas)
  let editando = null;    // producto abierto en el modal
  let imagenModal = "";   // imagen elegida en el modal

  const fmt = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", minimumFractionDigits: 0, maximumFractionDigits: 2 });
  const redondear2 = (n) => Math.round(n * 100) / 100;
  const fmt2 = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fmtPrecio = (n) => (redondear2(n) % 1 ? fmt2 : fmt).format(redondear2(n));
  const leerPrecio = (txt) => { const n = U.parseNumero(txt); return n > 0 ? redondear2(n) : null; };
  const precioVar = (p, v) => U.precioDe(p, v);
  const sinAlgunPrecio = (p) => p.variantes.some((v) => !precioVar(p, v));
  // Precio único si todos los modelos valen lo mismo; undefined si hay distintos
  function precioComun(p) {
    const ps = [...new Set(p.variantes.map((v) => precioVar(p, v)))];
    return ps.length <= 1 ? (ps[0] ?? null) : undefined;
  }
  function ponerPrecioATodos(p, valor) {
    p.variantes.forEach((v) => (v.precio = valor));
    delete p.precio;
  }

  // ============ Utilidades ============
  const clonar = (o) => JSON.parse(JSON.stringify(o));
  const escapar = (t) => String(t == null ? "" : t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const norm = (t) => U.sinAcentos(String(t || "")).toLowerCase();

  function toast(msg, ms = 2500) {
    const t = $("#toast");
    t.textContent = msg;
    t.classList.add("visible");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => t.classList.remove("visible"), ms);
  }

  // ===== Avisos dentro de la página (no se pueden bloquear como alert/confirm) =====
  function ventana(mensaje, { botones = [["Aceptar", true]], campo = false } = {}) {
    return new Promise((ok) => {
      const d = document.createElement("dialog");
      d.className = "modal modal--chico aviso-dlg";
      d.innerHTML = `<form method="dialog"><div class="modal__body"><p class="aviso-txt"></p>
        ${campo ? '<input class="aviso-campo">' : ""}</div>
        <div class="modal__foot"><span class="flex1"></span>${botones.map(([t], i) =>
          `<button value="${i}" class="b ${i === botones.length - 1 ? "b--pri" : "b--sec"}">${escapar(t)}</button>`).join("")}</div></form>`;
      d.querySelector(".aviso-txt").textContent = mensaje;
      document.body.appendChild(d);
      d.addEventListener("close", () => {
        const i = d.returnValue === "" ? -1 : +d.returnValue;
        const valor = campo ? d.querySelector(".aviso-campo").value.trim() : null;
        d.remove();
        ok(i < 0 ? (campo ? null : false) : (campo ? (botones[i][1] ? valor : null) : botones[i][1]));
      });
      d.showModal();
      if (campo) d.querySelector(".aviso-campo").focus();
    });
  }
  const avisar = (m) => ventana(m);
  const preguntar = (m, si = "Sí", no = "Cancelar") => ventana(m, { botones: [[no, false], [si, true]] });
  const pedirTexto = (m) => ventana(m, { botones: [["Cancelar", false], ["Aceptar", true]], campo: true });

  function srcImagen(img) {
    if (!img) return "";
    return imagenesLocales[img] || img;
  }

  function iconoCat(id) {
    const c = datos.categorias.find((x) => x.id === id);
    return c ? c.icono : "📦";
  }

  function stockTotal(p) {
    return p.variantes.reduce((s, v) => s + (Number(v.stock) || 0), 0);
  }

  // ============ Estado / borrador ============
  function marcarCambio() {
    sucio = true;
    datos.actualizado = new Date().toISOString();
    try {
      localStorage.setItem(CLAVE_BORRADOR, JSON.stringify(datos));
      localStorage.setItem(CLAVE_META, JSON.stringify({ baseSha, fecha: Date.now() }));
    } catch (e) {
      toast("⚠️ No se pudo guardar el borrador en el navegador (¿muchas fotos sin publicar?). Publicá pronto.", 5000);
    }
    actualizarEstado();
  }

  function actualizarEstado() {
    const sinPrecio = datos.productos.filter(sinAlgunPrecio).length;
    $("#estado").innerHTML = (sucio ? '<span class="pill pill--warn">Cambios sin publicar</span>' : '<span class="pill pill--ok">Todo publicado</span>') +
      ` · ${datos.productos.length} productos · ${sinPrecio} sin precio`;
    $("#btn-publicar").disabled = !sucio;
    document.body.classList.toggle("sucio", sucio);
    $("#btn-descartar").disabled = !sucio;
  }

  window.addEventListener("beforeunload", (e) => {
    if (sucio && !localStorage.getItem(CLAVE_BORRADOR)) { e.preventDefault(); e.returnValue = ""; }
  });

  // ============ GitHub ============
  function gh() {
    const g = datos.config.github || {};
    return { owner: g.owner, repo: g.repo, branch: g.branch || "master", token: localStorage.getItem(CLAVE_TOKEN) || "" };
  }

  const MSG_PERMISO = "el token no tiene permiso para escribir. En GitHub → Settings → Developer settings → Fine-grained tokens → " +
    "abrí tu token → Edit → en 'Repository access' elegí PaginaWebGrupo5 y en 'Permissions → Contents' poné 'Read and write' → Update.";

  async function ghApi(ruta, opts = {}) {
    const { owner, repo, token } = gh();
    const res = await fetch(`https://api.github.com/repos/${owner}/${repo}${ruta ? "/" + ruta : ""}`, {
      cache: "no-store",
      ...opts,
      headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${token}`, ...(opts.headers || {}) },
    });
    if (!res.ok) {
      let msg = res.status + " " + res.statusText;
      try { msg = (await res.json()).message || msg; } catch (e) { /* */ }
      const err = new Error(msg); err.status = res.status; throw err;
    }
    return res;
  }

  function aBase64(texto) {
    const bytes = new TextEncoder().encode(texto);
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }

  async function shaDe(ruta) {
    const { branch } = gh();
    try {
      const r = await ghApi(`contents/${ruta}?ref=${encodeURIComponent(branch)}`);
      return (await r.json()).sha;
    } catch (e) {
      if (e.status === 404) return null;
      throw e;
    }
  }

  async function subirArchivo(ruta, base64, mensaje, sha) {
    const { branch } = gh();
    const body = { message: mensaje, content: base64, branch };
    if (sha) body.sha = sha;
    const r = await ghApi(`contents/${ruta}`, { method: "PUT", body: JSON.stringify(body) });
    return (await r.json()).content.sha;
  }

  async function leerCatalogoRemoto() {
    const { branch } = gh();
    let info;
    try {
      info = await (await ghApi(`contents/${RUTA_CATALOGO}?ref=${encodeURIComponent(branch)}`)).json();
    } catch (e) {
      if (e.status === 404) return null;
      throw e;
    }
    let texto;
    if (info.content && info.encoding === "base64") {
      const bin = atob(info.content.replace(/\s/g, ""));
      texto = new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
    } else {
      // Archivos grandes: GitHub no manda el contenido, se pide aparte en crudo
      const r = await ghApi(`git/blobs/${info.sha}`, { headers: { Accept: "application/vnd.github.raw" } });
      texto = await r.text();
    }
    const data = parsearCatalogo(texto);
    if (!catalogoValido(data)) throw new Error("el catálogo de GitHub vino incompleto");
    return { sha: info.sha, data };
  }

  function parsearCatalogo(texto) {
    const i = texto.indexOf("{");
    const j = texto.lastIndexOf("}");
    return JSON.parse(texto.slice(i, j + 1));
  }

  // Un catálogo sirve si tiene categorías y productos; arregla productos sin modelos
  function catalogoValido(d) {
    if (!d || !Array.isArray(d.categorias) || !Array.isArray(d.productos)) return false;
    d.productos.forEach((p) => { if (!Array.isArray(p.variantes)) p.variantes = []; });
    d.config = d.config || {};
    return true;
  }

  function textoCatalogo() {
    return "/* Catálogo generado. Editalo desde admin.html */\nwindow.CATALOGO = " + JSON.stringify(datos, null, 1) + ";\n";
  }

  // ============ Carga inicial ============
  async function iniciar() {
    datos = clonar(window.CATALOGO);
    datos.config.github = datos.config.github || { owner: "", repo: "", branch: "master" };

    if (gh().token) {
      try {
        const remoto = await leerCatalogoRemoto();
        if (remoto) { datos = remoto.data; baseSha = remoto.sha; }
      } catch (e) {
        toast("⚠️ No se pudo leer la última versión desde GitHub: " + e.message, 5000);
      }
    }

    // ¿Hay un borrador sin publicar? Se recupera solo (se puede descartar con "↩️ Descartar")
    const borrador = localStorage.getItem(CLAVE_BORRADOR);
    if (borrador) {
      try {
        const meta = JSON.parse(localStorage.getItem(CLAVE_META) || "{}");
        const b = JSON.parse(borrador);
        if (!catalogoValido(b)) throw new Error("borrador dañado");
        datos = b;
        if (meta.baseSha) baseSha = meta.baseSha;
        sucio = true;
        const fecha = meta.fecha ? new Date(meta.fecha).toLocaleString("es-AR") : "";
        toast(`Recuperé tus cambios sin publicar${fecha ? " del " + fecha : ""}. Publicalos o tocá "Descartar".`, 6000);
      } catch (e) {
        localStorage.removeItem(CLAVE_BORRADOR);
        localStorage.removeItem(CLAVE_META);
        toast("⚠️ Había un borrador guardado dañado y lo descarté.", 5000);
      }
    }

    datos.config.github = datos.config.github || { owner: "", repo: "", branch: "master" };
    llenarSelectCategorias();
    renderLista();
    renderCategorias();
    llenarConfig();
    llenarGithub();
    actualizarEstado();
  }

  // ============ Tabs ============
  $("#tabs").addEventListener("click", (e) => {
    const b = e.target.closest(".tab");
    if (!b) return;
    $$(".tab").forEach((t) => t.classList.toggle("activa", t === b));
    $$(".panel").forEach((p) => (p.hidden = p.id !== "tab-" + b.dataset.tab));
  });

  // ============ Lista de productos ============
  function llenarSelectCategorias() {
    const opciones = datos.categorias.map((c) => `<option value="${escapar(c.id)}">${c.icono} ${escapar(c.nombre)}</option>`).join("");
    $("#f-cat").innerHTML = `<option value="">Todas las categorías</option>` + opciones;
    $("#form-prod [name=categoria]").innerHTML = opciones;
  }

  function filtrados() {
    const q = norm($("#f-buscar").value).split(/\s+/).filter(Boolean);
    const cat = $("#f-cat").value;
    const est = $("#f-estado").value;
    return datos.productos.filter((p) => {
      if (cat && p.categoria !== cat) return false;
      if (est === "sinprecio" && !sinAlgunPrecio(p)) return false;
      if (est === "sinimagen" && p.imagen) return false;
      if (est === "ocultos" && p.visible !== false) return false;
      if (est === "sinstock" && stockTotal(p) > 0) return false;
      if (est === "destacados" && !p.destacado) return false;
      if (q.length) {
        const t = norm([p.nombre, p.descripcion, ...p.variantes.map((v) => v.modelo + " " + v.codigo)].join(" "));
        if (!q.every((w) => t.includes(w))) return false;
      }
      return true;
    });
  }

  // La lista se dibuja de a partes (más fluido): 60 filas y se agregan más al bajar
  const FILAS = 60;
  let filasVisibles = FILAS;
  function renderLista(reiniciar) {
    if (reiniciar === true) filasVisibles = FILAS;
    const lista = filtrados();
    $("#resumen").textContent = `${lista.length} de ${datos.productos.length} productos`;
    const resto = lista.length - filasVisibles;
    $("#lista").innerHTML = lista.slice(0, filasVisibles).map((p) => {
      const cat = datos.categorias.find((c) => c.id === p.categoria);
      const st = stockTotal(p);
      const vars = p.variantes.length > 1 ? `<small>${p.variantes.length} modelos</small>` : `<small>Cód. ${escapar(p.variantes[0]?.codigo || "—")}</small>`;
      return `<tr data-id="${escapar(p.id)}" class="${p.visible === false ? "oculto" : ""}">
        <td class="thumb" data-accion="editar">${p.imagen ? `<img src="${escapar(srcImagen(p.imagen))}" loading="lazy" alt="">` : `<span>${iconoCat(p.categoria)}</span>`}</td>
        <td class="nom" data-accion="editar"><strong>${escapar(p.nombre)}</strong>${vars}
          <small class="${st > 0 ? "" : "rojo"}">Stock: ${st}</small></td>
        <td>${cat ? cat.icono + " " + escapar(cat.nombre) : "—"}</td>
        <td>${(() => {
          const pc = precioComun(p);
          if (pc === undefined) {
            const ps = p.variantes.map((v) => precioVar(p, v)).filter(Boolean);
            return `<span class="varios" data-accion="editar" title="Cada modelo tiene su precio: editalo con ✏️">${ps.length ? fmtPrecio(Math.min(...ps)) + " – " + fmtPrecio(Math.max(...ps)) : "Varios"}</span>`;
          }
          return `<input class="precio-in" type="text" inputmode="decimal" value="${pc ? pc.toFixed(pc % 1 ? 2 : 0).replace(".", ",") : ""}" placeholder="Consultar">`;
        })()}</td>
        <td><input class="vis-in" type="checkbox" ${p.visible !== false ? "checked" : ""}></td>
        <td><button class="b b--sec b--chico" data-accion="editar">✏️ Editar</button></td>
      </tr>`;
    }).join("") + (resto > 0
      ? `<tr class="fila-mas"><td colspan="6"><button class="b b--sec" data-accion="mas-filas">Mostrar ${Math.min(resto, FILAS)} más (quedan ${resto})</button></td></tr>`
      : "");
    const mas = $("#lista .fila-mas");
    if (mas && observadorFilas) observadorFilas.observe(mas);
  }
  function masFilas() {
    filasVisibles += FILAS;
    const y = window.scrollY;
    renderLista();
    window.scrollTo(0, y);
  }
  // Al llegar al final de la lista se cargan más filas solas
  const observadorFilas = "IntersectionObserver" in window
    ? new IntersectionObserver((en) => { if (en.some((e) => e.isIntersecting)) { observadorFilas.disconnect(); masFilas(); } }, { rootMargin: "300px" })
    : null;

  let tFiltro;
  $("#f-buscar").addEventListener("input", () => { clearTimeout(tFiltro); tFiltro = setTimeout(() => renderLista(true), 180); });
  ["#f-cat", "#f-estado"].forEach((s) => $(s).addEventListener("input", () => renderLista(true)));

  const productoDeFila = (el) => datos.productos.find((p) => p.id === el.closest("tr").dataset.id);

  $("#lista").addEventListener("change", (e) => {
    const p = productoDeFila(e.target);
    if (e.target.matches(".precio-in")) {
      ponerPrecioATodos(p, leerPrecio(e.target.value));
      marcarCambio();
    }
    if (e.target.matches(".vis-in")) {
      p.visible = e.target.checked;
      e.target.closest("tr").classList.toggle("oculto", !p.visible);
      marcarCambio();
    }
  });
  // Enter en un precio pasa al siguiente
  $("#lista").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target.matches(".precio-in")) {
      e.preventDefault();
      const ins = $$(".precio-in");
      const i = ins.indexOf(e.target);
      e.target.blur();
      if (ins[i + 1]) { ins[i + 1].focus(); ins[i + 1].select(); }
    }
  });
  $("#lista").addEventListener("click", (e) => {
    if (e.target.closest("[data-accion=mas-filas]")) { observadorFilas && observadorFilas.disconnect(); masFilas(); return; }
    if (e.target.closest("[data-accion=editar]")) abrirModal(productoDeFila(e.target));
  });

  // ============ Modal producto ============
  const modal = $("#modal");
  const form = $("#form-prod");

  function abrirModal(p, nuevo = false) {
    editando = p;
    $("#modal-titulo").textContent = nuevo ? "Nuevo producto" : "Editar producto";
    form.nombre.value = p.nombre;
    form.descripcion.value = p.descripcion || "";
    form.categoria.value = p.categoria;
    const pc = precioComun(p);
    form.precio.value = pc ? pc.toFixed(pc % 1 ? 2 : 0).replace(".", ",") : "";
    form.precio.placeholder = pc === undefined ? "Distinto por modelo (ver abajo)" : "Consultar";
    form.precio.dataset.inicial = form.precio.value;
    form.minimo.value = p.minimo || 1;
    form.visible.checked = p.visible !== false;
    form.destacado.checked = !!p.destacado;
    imagenModal = p.imagen || "";
    $("#img-url").value = /^https?:/.test(imagenModal) ? imagenModal : "";
    renderImagenModal();
    $("#variantes").innerHTML = "";
    (p.variantes.length ? p.variantes.map((v) => ({ ...v, precio: precioVar(p, v) })) : [{ modelo: "", codigo: "", stock: 0, precio: null }]).forEach(agregarFilaVariante);
    $("#btn-eliminar").hidden = nuevo;
    modal.dataset.nuevo = nuevo ? "1" : "";
    modal.showModal();
  }

  function renderImagenModal() {
    $("#img-prev").innerHTML = imagenModal
      ? `<img src="${escapar(srcImagen(imagenModal))}" alt="">`
      : `<span>${iconoCat(form.categoria.value)}<br><small>Sin foto — clic acá y Ctrl+V para pegar</small></span>`;
  }

  function agregarFilaVariante(v) {
    const tr = document.createElement("tr");
    tr.innerHTML = `<td><input class="v-modelo" value="${escapar(v.modelo || "")}" placeholder="(único)"></td>
      <td><input class="v-codigo" value="${escapar(v.codigo || "")}"></td>
      <td><input class="v-precio" type="text" inputmode="decimal" value="${v.precio ? v.precio.toFixed(v.precio % 1 ? 2 : 0).replace(".", ",") : ""}" placeholder="Consultar"></td>
      <td><input class="v-stock" type="number" value="${v.stock ?? 0}"></td>
      <td><button type="button" class="x" title="Quitar">✕</button></td>`;
    tr.querySelector(".x").onclick = () => tr.remove();
    $("#variantes").appendChild(tr);
  }
  $("#btn-add-var").onclick = () => agregarFilaVariante({ modelo: "", codigo: "", stock: 0, precio: leerPrecio(form.precio.value) });
  // Cambiar el precio general lo copia a todos los modelos
  form.precio.addEventListener("input", () => {
    $$("#variantes .v-precio").forEach((i) => (i.value = form.precio.value));
  });

  const cerrarModal = () => modal.close();
  $("#modal-cerrar").onclick = cerrarModal;
  $("#btn-cancelar").onclick = cerrarModal;
  form.categoria.addEventListener("change", () => !imagenModal && renderImagenModal());

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const variantes = $$("#variantes tr").map((tr) => ({
      modelo: $(".v-modelo", tr).value.trim(),
      codigo: $(".v-codigo", tr).value.trim(),
      stock: parseInt($(".v-stock", tr).value, 10) || 0,
      precio: leerPrecio($(".v-precio", tr).value),
    })).filter((v) => v.codigo || v.modelo);
    if (!variantes.length) { avisar("Agregá al menos un modelo/código."); return; }
    // Códigos repetidos en otros productos
    const otros = new Set(datos.productos.filter((p) => p !== editando).flatMap((p) => p.variantes.map((v) => v.codigo)).filter(Boolean));
    const rep = variantes.find((v) => v.codigo && otros.has(v.codigo));
    if (rep && !(await preguntar(`El código ${rep.codigo} ya está en otro producto. ¿Guardar igual?`, "Guardar igual"))) return;

    const p = editando;
    p.nombre = form.nombre.value.trim();
    p.descripcion = form.descripcion.value.trim();
    p.categoria = form.categoria.value;
    delete p.precio;
    p.minimo = Math.max(1, parseInt(form.minimo.value, 10) || 1);
    p.visible = form.visible.checked;
    p.destacado = form.destacado.checked;
    p.imagen = imagenModal;
    p.variantes = variantes;
    if (modal.dataset.nuevo) datos.productos.unshift(p);
    marcarCambio();
    renderLista();
    modal.close();
    toast("✔ Guardado (recordá Publicar)");
  });

  $("#btn-eliminar").onclick = async () => {
    if (!(await preguntar(`¿Eliminar "${editando.nombre}"? (si solo querés esconderlo, destildá "Visible")`, "Eliminar"))) return;
    datos.productos = datos.productos.filter((p) => p !== editando);
    marcarCambio();
    renderLista();
    modal.close();
  };

  $("#btn-nuevo").onclick = () => {
    const base = "nuevo-producto";
    let id = base, i = 2;
    while (datos.productos.some((p) => p.id === id)) id = base + "-" + i++;
    abrirModal({ id, nombre: "", descripcion: "", categoria: $("#f-cat").value || datos.categorias[0].id, minimo: 1, imagen: "", visible: true, destacado: false, variantes: [] }, true);
  };

  // ----- Imágenes -----
  $("#img-buscar").onclick = () => {
    const q = form.nombre.value || editando.nombre;
    window.open("https://www.google.com/search?tbm=isch&q=" + encodeURIComponent(q), "_blank", "noopener");
  };
  $("#img-quitar").onclick = () => { imagenModal = ""; $("#img-url").value = ""; renderImagenModal(); };
  $("#img-url").addEventListener("change", async (e) => {
    const url = e.target.value.trim();
    if (!url) return;
    // Intentar descargarla para guardarla en la web (si el sitio lo permite)
    try {
      const r = await fetch(url, { mode: "cors" });
      if (!r.ok) throw new Error();
      const blob = await r.blob();
      if (!blob.type.startsWith("image/")) throw new Error();
      await usarArchivoImagen(blob);
    } catch (err) {
      imagenModal = url;
      renderImagenModal();
      toast("Se usará el link directo. Si la foto deja de verse, mejor subila desde tu compu.", 4000);
    }
  });
  $("#img-archivo").addEventListener("change", (e) => e.target.files[0] && usarArchivoImagen(e.target.files[0]));
  modal.addEventListener("paste", (e) => {
    const item = [...(e.clipboardData?.items || [])].find((i) => i.type.startsWith("image/"));
    if (item) { e.preventDefault(); usarArchivoImagen(item.getAsFile()); }
  });
  $("#img-prev").addEventListener("dragover", (e) => e.preventDefault());
  $("#img-prev").addEventListener("drop", (e) => {
    e.preventDefault();
    const f = [...e.dataTransfer.files].find((x) => x.type.startsWith("image/"));
    if (f) usarArchivoImagen(f);
  });

  function achicarImagen(blob, max = 800) {
    return new Promise((ok, mal) => {
      const img = new Image();
      img.onload = () => {
        const esc = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement("canvas");
        c.width = Math.round(img.width * esc);
        c.height = Math.round(img.height * esc);
        const ctx = c.getContext("2d");
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(img.src);
        ok(c.toDataURL("image/jpeg", 0.85));
      };
      img.onerror = () => mal(new Error("No se pudo leer la imagen"));
      img.src = URL.createObjectURL(blob);
    });
  }

  async function usarArchivoImagen(blob) {
    try {
      $("#img-prev").innerHTML = "<span>⏳ Procesando…</span>";
      const dataUrl = await achicarImagen(blob);
      const { token } = gh();
      if (token) {
        const ruta = `${RUTA_IMAGENES}${U.slug(form.nombre.value || editando.id)}-${Date.now().toString(36)}.jpg`;
        $("#img-prev").innerHTML = "<span>⏳ Subiendo foto…</span>";
        await subirArchivo(ruta, dataUrl.split(",")[1], `Foto: ${form.nombre.value || editando.id}`);
        imagenesLocales[ruta] = dataUrl;
        imagenModal = ruta;
        toast("✔ Foto subida");
      } else {
        imagenModal = dataUrl; // queda dentro del catálogo
        toast("Foto agregada. (Conectá GitHub en 'Conexión' para que se guarde como archivo)", 4000);
      }
      $("#img-url").value = "";
      renderImagenModal();
    } catch (err) {
      avisar("No se pudo usar la imagen: " + err.message);
      renderImagenModal();
    }
  }

  // ============ Modo fotos rápido ============
  // Recorre los productos sin foto (con los filtros actuales) para pegarles una imagen uno tras otro.
  const mf = $("#modal-fotos");
  let colaFotos = [], posFoto = 0, guardandoFoto = false;

  async function guardarFoto(p, blob) {
    const dataUrl = await achicarImagen(blob);
    const { token } = gh();
    if (token) {
      const ruta = `${RUTA_IMAGENES}${U.slug(p.nombre || p.id)}-${Date.now().toString(36)}.jpg`;
      await subirArchivo(ruta, dataUrl.split(",")[1], `Foto: ${p.nombre}`);
      imagenesLocales[ruta] = dataUrl;
      p.imagen = ruta;
    } else {
      p.imagen = dataUrl;
    }
    marcarCambio();
    return dataUrl;
  }

  function mostrarFoto() {
    if (posFoto >= colaFotos.length) {
      mf.close();
      renderLista();
      avisar(colaFotos.length ? "🎉 ¡Listo! Recorriste todos los productos sin foto." : "Todos los productos de la lista ya tienen foto.");
      return;
    }
    const p = colaFotos[posFoto];
    const cat = datos.categorias.find((c) => c.id === p.categoria);
    $("#fotos-prog").textContent = `${posFoto + 1} de ${colaFotos.length}`;
    $("#fotos-barra").style.width = `${(posFoto / colaFotos.length) * 100}%`;
    $("#fotos-cat").textContent = cat ? `${cat.icono} ${cat.nombre}` : "";
    $("#fotos-nombre").textContent = p.nombre;
    const cods = p.variantes.map((v) => v.codigo).filter(Boolean);
    $("#fotos-cod").textContent = cods.length ? `Cód. ${cods.slice(0, 4).join(", ")}${cods.length > 4 ? "…" : ""}` : "";
    $("#fotos-zona").innerHTML = p.imagen
      ? `<img src="${escapar(srcImagen(p.imagen))}" alt="">`
      : `<span>📋<br>Pegá la foto acá<br><small>Ctrl+V · o arrastrala · o tocá para elegir un archivo</small></span>`;
    $("#fotos-ant").disabled = posFoto === 0;
    $("#fotos-zona").focus();
  }

  async function fotoRecibida(blob) {
    if (guardandoFoto || !blob) return;
    guardandoFoto = true;
    const p = colaFotos[posFoto];
    $("#fotos-zona").innerHTML = "<span>⏳ Guardando…</span>";
    try {
      const dataUrl = await guardarFoto(p, blob);
      $("#fotos-zona").innerHTML = `<img src="${dataUrl}" alt=""><b class="fotos__ok">✔</b>`;
      const r = $("#fotos-zona").getBoundingClientRect();
      if (window.Efectos) Efectos.chispas(r.left + r.width / 2, r.top + r.height / 2, 18);
      setTimeout(() => { posFoto++; guardandoFoto = false; mostrarFoto(); }, 700);
    } catch (err) {
      guardandoFoto = false;
      avisar("No se pudo guardar la foto: " + err.message);
      mostrarFoto();
    }
  }

  $("#btn-fotos").onclick = () => {
    colaFotos = filtrados().filter((p) => !p.imagen);
    posFoto = 0;
    if (!colaFotos.length) { avisar("Todos los productos de la lista ya tienen foto."); return; }
    mf.showModal();
    mostrarFoto();
  };
  $("#fotos-buscar").onclick = () => {
    const p = colaFotos[posFoto];
    // Siempre en la misma pestaña, así no se llena de pestañas
    window.open("https://www.google.com/search?tbm=isch&q=" + encodeURIComponent(p.nombre), "geo-fotos");
  };
  $("#fotos-saltar").onclick = () => { posFoto++; mostrarFoto(); };
  $("#fotos-ant").onclick = () => { if (posFoto > 0) { posFoto--; mostrarFoto(); } };
  $("#fotos-cerrar").onclick = () => { mf.close(); renderLista(); };
  mf.addEventListener("cancel", () => renderLista());
  mf.addEventListener("paste", (e) => {
    const item = [...(e.clipboardData?.items || [])].find((i) => i.type.startsWith("image/"));
    if (item) { e.preventDefault(); fotoRecibida(item.getAsFile()); }
  });
  $("#fotos-zona").addEventListener("click", () => $("#fotos-archivo").click());
  $("#fotos-archivo").addEventListener("change", (e) => { fotoRecibida(e.target.files[0]); e.target.value = ""; });
  $("#fotos-zona").addEventListener("dragover", (e) => e.preventDefault());
  $("#fotos-zona").addEventListener("drop", (e) => {
    e.preventDefault();
    fotoRecibida([...e.dataTransfer.files].find((x) => x.type.startsWith("image/")));
  });

  // ============ Ajuste masivo de precios ============
  $("#btn-ajuste").onclick = () => $("#modal-ajuste").showModal();
  $("#form-ajuste").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target;
    const pct = parseFloat(f.pct.value);
    const red = parseInt(f.redondeo.value, 10);
    if (!pct) return;
    const lista = (f.alcance.value === "todos" ? datos.productos : filtrados()).filter((p) => p.variantes.some((v) => precioVar(p, v)));
    if (!(await preguntar(`Se van a modificar los precios de ${lista.length} productos un ${pct}%. ¿Continuar?`, "Aplicar"))) return;
    lista.forEach((p) => {
      p.variantes.forEach((v) => {
        const pr = precioVar(p, v);
        v.precio = pr ? Math.max(red === 1 ? 0.01 : red, red === 1 ? redondear2(pr * (1 + pct / 100)) : Math.round((pr * (1 + pct / 100)) / red) * red) : null;
      });
      delete p.precio;
    });
    marcarCambio();
    renderLista();
    $("#modal-ajuste").close();
    toast(`✔ ${lista.length} precios actualizados`);
  });

  // ============ Categorías ============
  function renderCategorias() {
    const conteo = {};
    datos.productos.forEach((p) => (conteo[p.categoria] = (conteo[p.categoria] || 0) + 1));
    $("#lista-cats").innerHTML = datos.categorias.map((c, i) => `
      <div class="cat-fila" data-i="${i}">
        <input class="c-icono" value="${escapar(c.icono)}" maxlength="4">
        <input class="c-nombre" value="${escapar(c.nombre)}">
        <span class="c-n">${conteo[c.id] || 0} productos</span>
        <button class="b b--sec b--chico" data-acc="up" ${i === 0 ? "disabled" : ""}>▲</button>
        <button class="b b--sec b--chico" data-acc="down" ${i === datos.categorias.length - 1 ? "disabled" : ""}>▼</button>
        <button class="b b--peligro b--chico" data-acc="del">✕</button>
      </div>`).join("");
  }
  $("#lista-cats").addEventListener("change", (e) => {
    const i = +e.target.closest(".cat-fila").dataset.i;
    const c = datos.categorias[i];
    if (e.target.matches(".c-icono")) c.icono = e.target.value.trim() || "📦";
    if (e.target.matches(".c-nombre")) c.nombre = e.target.value.trim() || c.nombre;
    marcarCambio(); llenarSelectCategorias(); renderLista();
  });
  $("#lista-cats").addEventListener("click", async (e) => {
    const b = e.target.closest("button[data-acc]");
    if (!b) return;
    const i = +b.closest(".cat-fila").dataset.i;
    const cs = datos.categorias;
    if (b.dataset.acc === "up") [cs[i - 1], cs[i]] = [cs[i], cs[i - 1]];
    if (b.dataset.acc === "down") [cs[i + 1], cs[i]] = [cs[i], cs[i + 1]];
    if (b.dataset.acc === "del") {
      const n = datos.productos.filter((p) => p.categoria === cs[i].id).length;
      if (n) { avisar(`Esta categoría tiene ${n} productos. Movelos a otra antes de borrarla.`); return; }
      if (!(await preguntar(`¿Borrar la categoría "${cs[i].nombre}"?`, "Borrar"))) return;
      cs.splice(i, 1);
    }
    marcarCambio(); renderCategorias(); llenarSelectCategorias(); renderLista();
  });
  $("#btn-nueva-cat").onclick = async () => {
    const nombre = await pedirTexto("Nombre de la nueva categoría:");
    if (!nombre) return;
    let id = U.slug(nombre) || "categoria", i = 2;
    while (datos.categorias.some((c) => c.id === id)) id = U.slug(nombre) + "-" + i++;
    datos.categorias.push({ id, nombre, icono: "📦" });
    marcarCambio(); renderCategorias(); llenarSelectCategorias();
  };

  // ============ Config ============
  function llenarConfig() {
    const f = $("#form-config"), c = datos.config;
    ["nombreEmpresa", "eslogan", "whatsapp", "direccion", "horario", "instagram", "compraMinima"].forEach((k) => (f[k].value = c[k] ?? ""));
    f.mostrarStock.checked = !!c.mostrarStock;
  }
  $("#form-config").addEventListener("submit", (e) => {
    e.preventDefault();
    const f = e.target, c = datos.config;
    ["nombreEmpresa", "eslogan", "direccion", "horario", "instagram"].forEach((k) => (c[k] = f[k].value.trim()));
    c.whatsapp = f.whatsapp.value.replace(/\D/g, "");
    if (c.whatsapp.length === 10) c.whatsapp = "549" + c.whatsapp; // número argentino sin código de país
    f.whatsapp.value = c.whatsapp;
    c.compraMinima = Math.max(0, parseFloat(f.compraMinima.value) || 0);
    c.mostrarStock = f.mostrarStock.checked;
    marcarCambio();
    toast("✔ Datos guardados (recordá Publicar)");
  });

  // ============ Conexión GitHub ============
  function llenarGithub() {
    const f = $("#form-github"), g = gh();
    f.owner.value = g.owner || ""; f.repo.value = g.repo || ""; f.branch.value = g.branch || "master";
    f.token.value = "";
    f.token.placeholder = g.token ? "•••••••• (guardado)" : "github_pat_…";
    $("#gh-estado").textContent = g.token ? "🔑 Token guardado en este navegador." : "Sin token: podés editar, pero para publicar hay que conectarse.";
  }
  $("#form-github").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target;
    // Acepta "usuario/repositorio" o un link de GitHub en el campo Repositorio
    let owner = f.owner.value.trim(), repo = f.repo.value.trim().replace(/^https?:\/\/github\.com\//i, "").replace(/\.git$/, "").replace(/\/+$/, "");
    if (repo.includes("/")) { [owner, repo] = repo.split("/").slice(-2); }
    const nuevo = { owner, repo, branch: f.branch.value.trim() || "master" };
    const cambio = JSON.stringify(nuevo) !== JSON.stringify(datos.config.github);
    datos.config.github = nuevo;
    if (f.token.value.trim()) localStorage.setItem(CLAVE_TOKEN, f.token.value.trim());
    if (cambio) marcarCambio();
    $("#gh-estado").textContent = "Probando…";
    try {
      const r = await ghApi("");
      const repo = await r.json();
      if (!repo.permissions || !repo.permissions.push) throw new Error("tu usuario no tiene permiso de escritura en este repositorio");
      // Prueba real de escritura: crea un dato suelto que no cambia la web
      try {
        await ghApi("git/blobs", { method: "POST", body: JSON.stringify({ content: "prueba", encoding: "utf-8" }) });
      } catch (e) {
        if (e.status === 403 || e.status === 404) throw new Error(MSG_PERMISO);
        throw e;
      }
      baseSha = await shaDe(RUTA_CATALOGO);
      $("#gh-estado").textContent = `✅ Conectado a ${repo.full_name}. Ya podés publicar.`;
    } catch (err) {
      $("#gh-estado").textContent = "❌ No se pudo conectar: " + err.message;
    }
    llenarGithub_soloPlaceholder();
    f.owner.value = nuevo.owner; f.repo.value = nuevo.repo; f.branch.value = nuevo.branch;
  });
  function llenarGithub_soloPlaceholder() {
    const f = $("#form-github");
    f.token.value = "";
    f.token.placeholder = gh().token ? "•••••••• (guardado)" : "github_pat_…";
  }
  $("#btn-olvidar").onclick = () => { localStorage.removeItem(CLAVE_TOKEN); llenarGithub(); toast("Token borrado de este navegador"); };

  // ============ Publicar / descargar / descartar ============
  $("#btn-publicar").onclick = async () => {
    const { token } = gh();
    if (!token) {
      avisar("Para publicar primero conectate a GitHub en la pestaña 'Conexión'. También podés descargar el archivo desde ahí.");
      $('[data-tab="github"]').click();
      return;
    }
    const b = $("#btn-publicar");
    b.disabled = true; b.textContent = "⏳ Publicando…";
    try {
      const shaActual = await shaDe(RUTA_CATALOGO);
      if (baseSha && shaActual && shaActual !== baseSha &&
          !(await preguntar("Alguien publicó cambios desde otro lado mientras editabas. Si seguís, se reemplazan por los tuyos. ¿Publicar igual?", "Publicar igual"))) {
        throw new Error("cancelado");
      }
      // Fotos que quedaron dentro del catálogo (cargadas sin conexión): subirlas como archivo
      for (const p of datos.productos) {
        if (p.imagen && p.imagen.startsWith("data:image")) {
          const ruta = `${RUTA_IMAGENES}${U.slug(p.nombre || p.id)}-${Date.now().toString(36)}.jpg`;
          await subirArchivo(ruta, p.imagen.split(",")[1], `Foto: ${p.nombre}`);
          imagenesLocales[ruta] = p.imagen;
          p.imagen = ruta;
        }
      }
      datos.actualizado = new Date().toISOString();
      baseSha = await subirArchivo(RUTA_CATALOGO, aBase64(textoCatalogo()), "Actualización del catálogo desde el panel", shaActual);
      sucio = false;
      localStorage.removeItem(CLAVE_BORRADOR);
      localStorage.removeItem(CLAVE_META);
      renderLista();
      toast("🚀 ¡Publicado! La web se actualiza en 1 o 2 minutos.", 5000);
    } catch (err) {
      if (err.message !== "cancelado") {
        const sinPermiso = err.status === 403 || /not accessible by personal access token/i.test(err.message);
        avisar("No se pudo publicar: " + (sinPermiso ? MSG_PERMISO : err.message) + "\n\nTus cambios siguen guardados en este navegador.");
      }
    } finally {
      b.textContent = "🚀 Publicar cambios";
      actualizarEstado();
    }
  };

  $("#btn-descargar").onclick = () => {
    const blob = new Blob([textoCatalogo()], { type: "text/javascript" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "catalogo.js";
    a.click();
    URL.revokeObjectURL(a.href);
  };

  $("#btn-descartar").onclick = async () => {
    if (!(await preguntar("¿Descartar todos los cambios que no publicaste?", "Descartar"))) return;
    localStorage.removeItem(CLAVE_BORRADOR);
    localStorage.removeItem(CLAVE_META);
    sucio = false;
    location.reload();
  };

  $("#btn-preview").addEventListener("click", () => {
    try { localStorage.setItem(CLAVE_BORRADOR, JSON.stringify(datos)); } catch (e) { /* */ }
  });

  // ============ Importar Excel ============
  function cargarSheetJS() {
    if (window.XLSX) return Promise.resolve();
    return new Promise((ok, mal) => {
      const s = document.createElement("script");
      s.src = "https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js";
      s.onload = ok;
      s.onerror = () => mal(new Error("No se pudo cargar el lector de Excel (¿sin internet?)"));
      document.head.appendChild(s);
    });
  }

  $("#archivo-excel").addEventListener("change", async (e) => {
    const archivo = e.target.files[0];
    if (!archivo) return;
    const out = $("#imp-resultado");
    out.innerHTML = "⏳ Leyendo Excel…";
    try {
      await cargarSheetJS();
      const wb = window.XLSX.read(await archivo.arrayBuffer());
      const hoja = window.XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: null, raw: true });
      const filas = U.leerFilasCaddis(hoja);
      const plan = planificarImportacion(filas, $("#imp-cero").checked, $("#imp-precios").checked);
      out.innerHTML = `<div class="imp-plan">
        <p><b>${filas.length}</b> filas leídas.</p>
        <ul>
          <li>🔄 Stock actualizado: <b>${plan.stockCambiado}</b> códigos</li>
          <li>💲 Precios actualizados: <b>${plan.preciosCambiados}</b> códigos</li>
          <li>➕ Productos nuevos: <b>${plan.nuevos.length}</b> ${plan.variantesNuevas ? `(+ ${plan.variantesNuevas} modelos agregados a fundas existentes)` : ""}</li>
          <li>🚫 Quedan sin stock (no se muestran): <b>${plan.sinStock}</b> códigos</li>
        </ul>
        ${plan.nuevos.length ? `<details><summary>Ver nuevos</summary><ul>${plan.nuevos.slice(0, 200).map((p) => `<li>${escapar(p.nombre)}</li>`).join("")}</ul></details>` : ""}
        <button class="b b--pri" id="imp-aplicar">Aplicar cambios</button></div>`;
      $("#imp-aplicar").onclick = () => {
        plan.aplicar();
        marcarCambio();
        renderLista(); renderCategorias();
        out.innerHTML = "✅ Importación aplicada. Revisá los productos nuevos (filtrá por 'Sin precio') y después tocá <b>Publicar</b>.";
        e.target.value = "";
      };
    } catch (err) {
      out.innerHTML = "❌ " + escapar(err.message);
    }
  });

  function planificarImportacion(filas, ponerCero, actualizarPrecios) {
    const tieneStock = filas.some((f) => f.stock != null);
    const tienePrecio = actualizarPrecios && filas.some((f) => f.tienePrecio);
    const porCodigo = new Map(filas.map((f) => [f.codigo, f]));
    const cambios = [];
    let stockCambiado = 0, preciosCambiados = 0, sinStock = 0;
    const existentes = new Set();

    for (const p of datos.productos) {
      for (const v of p.variantes) {
        existentes.add(v.codigo);
        const f = porCodigo.get(v.codigo);
        if (tieneStock) {
          const nuevo = f ? f.stock : (ponerCero ? 0 : v.stock);
          if (nuevo !== v.stock) { stockCambiado++; cambios.push(() => (v.stock = nuevo)); }
          if (!(nuevo > 0)) sinStock++;
        }
        if (tienePrecio && f) {
          const actual = precioVar(p, v);
          if (f.precio !== actual) { preciosCambiados++; cambios.push(() => (v.precio = f.precio)); }
          else if (v.precio == null && p.precio != null) cambios.push(() => (v.precio = f.precio));
        }
      }
      if (tienePrecio) cambios.push(() => {
        p.variantes.forEach((v) => { if (v.precio === undefined) v.precio = p.precio ?? null; });
        delete p.precio;
      });
    }

    // Productos nuevos: solo si el Excel trae stock (un Excel de precios no agrega artículos)
    const nuevasFilas = tieneStock ? filas.filter((f) => !existentes.has(f.codigo) && f.stock > 0 && f.nombre) : [];
    const porNombre = new Map(datos.productos.map((p) => [norm(p.nombre), p]));
    const sueltas = [];
    let variantesNuevas = 0;
    for (const f of nuevasFilas) {
      const sep = U.categorizar(f.nombre) === "fundas" ? U.separarModelo(U.limpiarTexto(f.nombre)) : null;
      const grupo = sep && porNombre.get(norm(U.nombreBonito(sep.diseno)));
      if (grupo && grupo.variantes.length > 1) {
        variantesNuevas++;
        const modelo = U.modeloBonito(sep.modelo);
        cambios.push(() => grupo.variantes.push({ codigo: f.codigo, modelo, stock: f.stock, precio: f.precio ?? null }));
      } else sueltas.push({ ...f, precio: f.precio ?? null });
    }
    const nuevos = U.armarProductos(sueltas);
    const ids = new Set(datos.productos.map((p) => p.id));
    nuevos.forEach((p) => {
      let id = p.id, i = 2;
      while (ids.has(id)) id = p.id + "-" + i++;
      p.id = id; ids.add(id);
      if (!datos.categorias.some((c) => c.id === p.categoria)) {
        const base = U.CATEGORIAS_BASE.find((c) => c.id === p.categoria);
        if (base) cambios.push(() => datos.categorias.some((c) => c.id === base.id) || datos.categorias.push({ ...base }));
      }
    });

    return {
      stockCambiado, preciosCambiados, sinStock, nuevos, variantesNuevas,
      aplicar() {
        cambios.forEach((fn) => fn());
        datos.productos.push(...nuevos);
      },
    };
  }

  // ---------- Sesión (30 minutos, la controla middleware.js en Vercel) ----------
  (function sesion() {
    const m = document.cookie.match(/(?:^|;\s*)geo_sesion_exp=(\d+)/);
    if (!m) return; // sin login (archivo local): no hay sesión que controlar
    const exp = Number(m[1]) * 1000;
    $("#sesion").hidden = false;
    $("#btn-salir").hidden = false;
    let avisado = false;
    function tic() {
      const falta = exp - Date.now();
      if (falta <= 0) {
        location.replace("login.html?expirada=1");
        return;
      }
      const min = Math.floor(falta / 60000), seg = Math.floor((falta % 60000) / 1000);
      $("#sesion-t").textContent = `${min}:${String(seg).padStart(2, "0")}`;
      $("#sesion").classList.toggle("sesion--poca", falta < 3 * 60000);
      if (!avisado && falta < 2 * 60000) {
        avisado = true;
        toast("⏱️ La sesión vence en menos de 2 minutos. Tus cambios sin publicar quedan guardados.", 6000);
      }
      setTimeout(tic, 1000);
    }
    tic();
  })();

  iniciar().catch((err) => {
    console.error(err);
    $("#estado").textContent = "⚠️ Error al cargar: " + err.message + " (probá recargar con Ctrl+F5)";
  });
})();
