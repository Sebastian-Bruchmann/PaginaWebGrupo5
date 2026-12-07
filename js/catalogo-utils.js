/* ============================================================
   Utilidades del catálogo: limpieza de nombres, categorías y
   agrupado de variantes. Se usa en la web, en el panel de
   edición (importar Excel de Caddis) y en el script inicial.
   ============================================================ */
(function (root) {
  "use strict";

  const CATEGORIAS_BASE = [
    { id: "fundas",      nombre: "Fundas",                  icono: "📱" },
    { id: "protectores", nombre: "Vidrios y protectores",   icono: "🛡️" },
    { id: "cargadores",  nombre: "Cargadores y fuentes",    icono: "🔌" },
    { id: "cables",      nombre: "Cables",                  icono: "🔗" },
    { id: "auto",        nombre: "Para el auto",            icono: "🚗" },
    { id: "powerbanks",  nombre: "Power banks",             icono: "🔋" },
    { id: "auriculares", nombre: "Auriculares",             icono: "🎧" },
    { id: "parlantes",   nombre: "Parlantes y micrófonos",  icono: "🔊" },
    { id: "relojes",     nombre: "Smartwatch y mallas",     icono: "⌚" },
    { id: "soportes",    nombre: "Soportes y trípodes",     icono: "🤳" },
    { id: "popsockets",  nombre: "Pop sockets, correas y más", icono: "💖" },
    { id: "adaptadores", nombre: "Adaptadores y conectividad", icono: "🔀" },
    { id: "computacion", nombre: "Computación y memorias",  icono: "💻" },
    { id: "gaming",      nombre: "Gaming",                  icono: "🎮" },
    { id: "baterias",    nombre: "Baterías",                icono: "🪫" },
    { id: "varios",      nombre: "Juguetes y varios",       icono: "🎁" },
  ];

  // Reglas en orden: la primera que coincide define la categoría.
  const REGLAS = [
    ["auto",        /\b(CARGADOR (DE )?AUTO|IN-CAR|TRANSMISOR FM|REPRODUCTOR DE FM)\b/],
    ["powerbanks",  /\b(CARGADOR PORTATIL|POWER ?BANKK?|POWERBANKK?)\b/],
    ["baterias",    /\b(BATERIA|CARGADOR UNIVERSAL)\b/],
    ["adaptadores", /\bADAPTADOR (AURICULAR|AUXILIAR)\b/],
    ["auriculares", /\b(AURICULAR|AURICULARES|AIRPODS|GOMITAS PARA AURICULARES)\b/],
    ["gaming",      /\b(JOYSTICK|CONSOLA|CABLE PLAY)\b/],
    ["relojes",     /\b(RELOJ|SMARTWACH|SMART WATCH|SMARTWATCH|MALLAS?|BAND)\b/],
    ["fundas",      /\b(FUNDAS?|SILICONE CASE|COVER CASE)\b/],
    ["protectores", /\b(VIDRIOS?|GLASS|HIDROGEL)\b/],
    ["computacion", /\b(MOUSE|TECLADO|MEMORIA|PEN DRIVE|TV STICK|LAPICERA|LAPTOP STAND|HUB|LECTOR)\b/],
    ["soportes",    /\bBASTON SELFIE\b/],
    ["cables",      /^(CABLES?|EXTENSOR)\b/],
    ["cargadores",  /\b(CARGADOR|CABEZAL|FUENTE|MAGSAFE CHARGER|BASE DE CARGA|ARO MAGSAFE|ENCHUFE|ADAPTADOR INTERNACIONAL)\b/],
    ["parlantes",   /\b(PARLANTE|MICROFONO)\b/],
    ["adaptadores", /\b(ADAPTADOR|ANTENA|RECEPTOR)\b/],
    ["soportes",    /\b(SOPORTES?|SOPAPA|TRIPODE|BASTON|ARO (DE )?LUZ|LUZ PARA TRIPODE|TARJETERO MAGNETICO|OJO DE PEZ)\b/],
    ["popsockets",  /\b(POP ?SOCKET|POP SOQUET|CORREAS?|COLGANTE|STRAP|ANILLO|BANDA RING|STICKERS|ESTUCHE|BRAZALETE|COMECABLE)\b/],
  ];

  function limpiarTexto(t) {
    return String(t == null ? "" : t)
      .replace(/&Ntilde;/g, "Ñ").replace(/&ntilde;/g, "ñ")
      .replace(/ALÃ\?/g, "ALÓ")
      .replace(/Ã\?/g, "Ñ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function sinAcentos(t) {
    return String(t).normalize("NFD").replace(/[̀-ͯ]/g, "");
  }

  function categorizar(nombre) {
    const n = sinAcentos(limpiarTexto(nombre)).toUpperCase();
    for (const [cat, re] of REGLAS) if (re.test(n)) return cat;
    return "varios";
  }

  // ---------- Nombres lindos ----------
  const MINUSCULAS = new Set(["de", "a", "con", "para", "y", "o", "en", "del", "sin", "por", "la", "el", "los", "las"]);
  const ESPECIALES = {
    IPHONE: "iPhone", IPH: "iPhone", "IPH.": "iPhone", USB: "USB", "USB-C": "USB-C", HDMI: "HDMI", JBL: "JBL", OTG: "OTG",
    FM: "FM", LED: "LED", LCD: "LCD", PD: "PD", BT: "BT", TV: "TV", PC: "PC", GB: "GB", MAH: "mAh",
    AKG: "AKG", CLD: "CLD", PS3: "PS3", PS4: "PS4", TPU: "TPU", QC: "QC", MI: "Mi", WIFI: "WiFi",
    MAGSAFE: "MagSafe", AIRPODS: "AirPods", EARPODS: "EarPods", FOXBOX: "Foxbox", ROYALCELL: "Royalcell",
    "C/": "c/", "C/TARJETERO": "c/ tarjetero", "C/CABLE": "c/ cable", "P/TABLET": "p/ tablet", "C/SOPORTE": "c/ soporte",
    "C/ALEXA": "c/ Alexa", "(M.L)": "", "IA": "IA", "+IA": "+IA", "F1": "F1", XO: "XO", NG: "NG", RCA: "RCA",
    "2RCA": "2 RCA", "3RCA": "3 RCA", "3RCA/3RCA": "3 RCA / 3 RCA", FE: "FE", PROMAX: "Pro Max", "14PRO": "14 Pro",
    "17PRO": "17 Pro", "50PRO": "50 Pro", "60PRO": "60 Pro", S22PLUS: "S22 Plus", S24ULTRA: "S24 Ultra",
    S25ULTRA: "S25 Ultra", S26ULTRA: "S26 Ultra", S25FE: "S25 FE", "5G": "5G", "4G": "4G",
  };

  const CORRECCIONES = {
    INALAMBRICO: "inalámbrico", INALAMBRICA: "inalámbrica", INALAMBRICOS: "inalámbricos", MAGNETICO: "magnético",
    MAGNETICA: "magnética", COLECCION: "colección", COMUN: "común", CORAZON: "corazón", OCEANO: "océano", JARDIN: "jardín",
    BOTANICO: "botánico", ANTIESPIA: "antiespía", LIQUIDO: "líquido", CAMARA: "cámara", IMPORTACION: "importación",
    DIA: "día", FORMULA: "fórmula", PORTATIL: "portátil", RAPIDA: "rápida", RAPIDO: "rápido", TELEVISION: "televisión",
    MICROFONO: "micrófono", BATERIA: "batería", BATERIAS: "baterías", ELECTRONICO: "electrónico", DIDACTICO: "didáctico",
    MAGICA: "mágica", METALICAS: "metálicas", AUTOMATICA: "automática", TRIPODE: "trípode", OPTICO: "óptico", LAPIZ: "lápiz",
    PAPA: "papá", REPLICA: "réplica", GENERACION: "generación", LAMPARA: "lámpara", BASTON: "bastón", ARCOIRIS: "arcoíris",
    BLUETOOT: "bluetooth", MOSUE: "mouse", SONYY: "Sonny", NVA: "nueva", POWERBANKK: "powerbank", CERTIFICAO: "certificado",
    DIBLE: "doble", UBS: "USB", SMARTWACH: "smartwatch", TIPOC: "tipo C", CELU: "celular", BCO: "blanco", AURIS: "auriculares",
    MT: "m", MTS: "m", METROS: "m", MM: "mm", ALO: "Aló", POP: "pop", SOQUET: "socket", TYPE: "tipo",
  };

  function palabraBonita(w, i) {
    const up = w.toUpperCase();
    if (ESPECIALES[up] !== undefined) return ESPECIALES[up];
    if (CORRECCIONES[up] !== undefined) {
      const c = CORRECCIONES[up];
      return i === 0 ? c.charAt(0).toUpperCase() + c.slice(1) : (/^[a-záéíóú]/.test(c) && !MINUSCULAS.has(c) ? c.charAt(0).toUpperCase() + c.slice(1) : c);
    }
    if (/\d/.test(w)) {
      return up.replace(/MAH$/, " mAh").replace(/(\d)MTS?$/, "$1 m").replace(/(\d)M$/, "$1 m")
        .replace(/(\d)MM$/, "$1 mm").replace(/(\d)CM$/, "$1 cm").replace(/MBPS$/, " Mbps").replace(/GHZ$/, " GHz");
    }
    const low = w.toLowerCase();
    if (i > 0 && MINUSCULAS.has(low)) return low;
    return low.charAt(0).toUpperCase() + low.slice(1);
  }

  function nombreBonito(t) {
    const palabras = limpiarTexto(t).split(" ");
    return palabras
      .map((w, i) => {
        if (ESPECIALES[w.toUpperCase()] !== undefined) return ESPECIALES[w.toUpperCase()];
        // Palabras compuestas con / o - (USB-TIPO, IPHONE/C/MICRO)
        if (/[\/-]/.test(w) && !/\d/.test(w)) {
          return w.split(/([\/-])/).map((x, j) => (x === "/" || x === "-" || !x) ? x : palabraBonita(x, i + j)).join("");
        }
        return palabraBonita(w, i);
      })
      .filter(Boolean)
      .join(" ")
      .replace(/\s+/g, " ")
      .replace(/\.+$/, "")
      .trim();
  }

  // ---------- Separar diseño / modelo (para fundas) ----------
  const RE_MODELO = /\s((IPHONE|SAMSUNG|MOTOROLA|MOTO|XIAOMI|REDMI)\b.*|(A|G|S|E)\d{2}\b.*)$/;

  function separarModelo(nombreLimpio) {
    const n = nombreLimpio.toUpperCase();
    const m = n.match(RE_MODELO);
    if (!m) return null;
    let diseno = n.slice(0, m.index).trim();
    let modelo = m[1].trim();
    // Palabra suelta al final ("... A56 DISEÑO")
    const cola = modelo.match(/\s(DISEÑO)$/);
    if (cola) { modelo = modelo.slice(0, cola.index).trim(); diseno += " " + cola[1]; }
    if (!diseno || diseno === "FUNDA") return null;
    return { diseno, modelo };
  }

  function modeloBonito(m) {
    let t = nombreBonito(m)
      .replace(/^Moto\b/, "Motorola")
      .replace(/^(A|G|S|E)(\d{2})/, (x) => x); // queda igual
    if (/^(A\d{2}|S\d{2})/.test(t)) t = "Samsung " + t;
    if (/^(G\d{2}|E\d{2})/.test(t)) t = "Motorola " + t;
    return t.replace(/\s+/g, " ").trim();
  }

  // ---------- Descripción automática ----------
  const MARCAS = ["ROYALCELL", "LEGATUS", "FOXBOX", "FOX BOX", "SAMSUNG", "MOTOROLA", "XIAOMI", "DINAX", "NETMAK", "LAMBOTECH",
    "HYTOSHI", "IBEK", "KINGSTON", "JBL", "KARSEN", "MALIBU", "CLD", "ALO", "ALÓ", "KIKIGO", "IMEGA", "OTAWA", "HAYLOU",
    "NOGA", "KEEKA", "ORYX", "PROCEL", "SEISA", "DATACELL", "YEXA", "IMAX", "SHARP", "LOLYPOP", "LOLY", "ARTIKO", "GTC"];

  function describir(nombre, categoria, cantVariantes) {
    const n = sinAcentos(limpiarTexto(nombre)).toUpperCase();
    const partes = [];
    const marca = MARCAS.find((m) => new RegExp("\\b" + sinAcentos(m) + "\\b").test(n));
    if (marca) partes.push("Marca " + nombreBonito(marca === "FOX BOX" ? "FOXBOX" : marca === "ALÓ" ? "ALO" : marca));
    const w = n.match(/(\d+)\s?W\b/); if (w) partes.push(w[1] + "W");
    const a = n.match(/(?:^|\s)(\d{1,2}(?:\.\d)?)\s?A\b/); if (a && ["cables", "cargadores", "auto", "powerbanks"].includes(categoria)) partes.push(a[1] + "A");
    const mah = n.match(/(\d+(?:\.\d+)?)\s?MAH/); if (mah) partes.push(mah[1].replace(".", "") + " mAh");
    const gb = n.match(/(\d+)\s?GB/); if (gb) partes.push(gb[1] + " GB");
    const largo = n.match(/(\d+(?:\.\d+)?)\s?(M|MT|MTS|METROS)\b/); if (largo && categoria === "cables") partes.push(largo[1] + " m");
    if (/C A C|C-C|TIPO C A C|USB C\+C/.test(n)) partes.push("Tipo C a Tipo C");
    else if (/C A LIGHTNING|TIPO C A IPHONE|C-IPH|C A IPHONE/.test(n)) partes.push("Tipo C a Lightning");
    else if (/LIGHTNING|IPHONE|\bIPH\b/.test(n) && ["cables", "cargadores", "auto"].includes(categoria)) partes.push("Lightning (iPhone)");
    else if (/TIPO C|USB-C|TYPE C/.test(n) && ["cables", "cargadores", "auto"].includes(categoria)) partes.push("Tipo C");
    else if (/MICRO|V8/.test(n) && ["cables", "cargadores", "auto"].includes(categoria)) partes.push("Micro USB");
    if (/CERTIFICAD/.test(n)) partes.push("Certificado");
    if (/CARGA RAPIDA|TURBO|RAPIDO|FAST/.test(n)) partes.push("Carga rápida");
    if (/INALAMBRIC|BLUETOOTH|\bBT\b|WIRELESS|TWS/.test(n)) partes.push("Inalámbrico");
    if (/MAGSAFE|MAGNETIC/.test(n)) partes.push("Magnético");
    if (/TARJETERO/.test(n)) partes.push("Con tarjetero");
    if (/VARIOS|VARIAS|SURTID|COLORES/.test(n)) partes.push("Modelos/colores surtidos");
    if (/REPLICA/.test(n)) partes.push("Réplica");
    if (cantVariantes > 1) partes.push(`Disponible para ${cantVariantes} modelos`);
    return partes.join(" · ");
  }

  // ---------- Armar productos desde filas {codigo, nombre, stock} ----------
  function slug(t) {
    return sinAcentos(t).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
  }

  function armarProductos(filas, { agrupar = true } = {}) {
    const limpias = filas.map((f) => ({ ...f, codigo: String(f.codigo).trim(), nombre: limpiarTexto(f.nombre) }));

    // Agrupar fundas del mismo diseño (aparecen 2+ veces con distinto modelo)
    const grupos = new Map();
    const sueltos = [];
    for (const f of limpias) {
      const cat = categorizar(f.nombre);
      const sep = agrupar && cat === "fundas" ? separarModelo(f.nombre) : null;
      if (sep) {
        const k = sep.diseno;
        if (!grupos.has(k)) grupos.set(k, []);
        grupos.get(k).push({ ...f, modelo: sep.modelo });
      } else sueltos.push(f);
    }

    const productos = [];
    const usados = new Set();
    const nuevoId = (base) => {
      let id = slug(base) || "producto";
      let i = 2;
      while (usados.has(id)) id = slug(base) + "-" + i++;
      usados.add(id);
      return id;
    };

    for (const [diseno, items] of grupos) {
      if (items.length < 2) { sueltos.push(...items.map(({ modelo, ...r }) => r)); continue; }
      items.forEach((it) => (it.modeloLindo = modeloBonito(it.modelo)));
      items.sort((a, b) => a.modeloLindo.localeCompare(b.modeloLindo, "es", { numeric: true, sensitivity: "base" }));
      const nombre = nombreBonito(diseno);
      productos.push({
        id: nuevoId(nombre),
        nombre,
        categoria: "fundas",
        descripcion: describir(diseno, "fundas", items.length),
        minimo: 1,
        imagen: "",
        visible: true,
        destacado: false,
        variantes: items.map((it) => ({ codigo: it.codigo, modelo: it.modeloLindo, stock: it.stock, precio: it.precio ?? null })),
      });
    }

    const porNombre = new Map();
    for (const f of sueltos) {
      const k = f.nombre.toUpperCase().replace(/[.\s]+$/, "");
      if (!porNombre.has(k)) porNombre.set(k, []);
      porNombre.get(k).push(f);
    }
    for (const lista of porNombre.values()) {
      const f = lista[0];
      const cat = categorizar(f.nombre);
      const nombre = nombreBonito(f.nombre);
      productos.push({
        id: nuevoId(nombre),
        nombre,
        categoria: cat,
        descripcion: describir(f.nombre, cat, 1),
        minimo: 1,
        imagen: "",
        visible: true,
        destacado: false,
        variantes: lista.length === 1
          ? [{ codigo: f.codigo, modelo: "", stock: f.stock, precio: f.precio ?? null }]
          : lista.map((x, i) => ({ codigo: x.codigo, modelo: "Opción " + (i + 1), stock: x.stock, precio: x.precio ?? null })),
      });
    }

    const orden = Object.fromEntries(CATEGORIAS_BASE.map((c, i) => [c.id, i]));
    productos.sort((a, b) => (orden[a.categoria] - orden[b.categoria]) || a.nombre.localeCompare(b.nombre, "es", { numeric: true }));
    return productos;
  }

  /* Convierte "1.104,30", "1,104.30", "$ 1104.3" o 1104.3 en número */
  function parseNumero(x) {
    if (typeof x === "number") return x;
    if (x == null) return NaN;
    let t = String(x).replace(/[^\d.,-]/g, "");
    if (!t) return NaN;
    const ultPunto = t.lastIndexOf("."), ultComa = t.lastIndexOf(",");
    if (ultPunto >= 0 && ultComa >= 0) {
      t = ultComa > ultPunto ? t.replace(/\./g, "").replace(",", ".") : t.replace(/,/g, "");
    } else if (ultComa >= 0) {
      t = /^\d{1,3}(,\d{3})+$/.test(t) ? t.replace(/,/g, "") : t.replace(",", ".");
    } else if (/^\d{1,3}(\.\d{3})+$/.test(t)) {
      t = t.replace(/\./g, "");
    }
    return parseFloat(t);
  }

  /* Lee filas de una hoja (array de objetos con los encabezados del Excel, leída con raw:true)
     y devuelve [{codigo, nombre, stock, precio}]. stock/precio quedan en null si la columna no existe;
     precio 0 o vacío = null (consultar). */
  function leerFilasCaddis(filasHoja) {
    const clave = (obj, re) => Object.keys(obj).find((k) => re.test(sinAcentos(k).trim().toLowerCase()));
    if (!filasHoja.length) return [];
    const ej = Object.assign({}, ...filasHoja.slice(0, 20));
    const kCod = clave(ej, /^cod/);
    const kStock = clave(ej, /stock|cantidad/);
    const kNom = clave(ej, /articulo|nombre|descrip|producto/);
    const kVar = clave(ej, /variante/);
    const kPrecio = clave(ej, /precio/);
    if (!kCod) throw new Error("No encontré la columna 'Codigo' en el Excel.");
    return filasHoja
      .filter((r) => r[kCod] != null && String(r[kCod]).trim() !== "")
      .map((r) => {
        const precio = kPrecio ? parseNumero(r[kPrecio]) : NaN;
        return {
          codigo: String(r[kCod]).trim(),
          nombre: kNom ? limpiarTexto([r[kNom], kVar ? r[kVar] : ""].filter(Boolean).join(" ")) : "",
          stock: kStock ? parseNumero(r[kStock]) || 0 : null,
          precio: kPrecio ? (isFinite(precio) && precio > 0 ? Math.round(precio * 100) / 100 : null) : undefined,
          tienePrecio: !!kPrecio,
        };
      });
  }

  /* Precio de una variante (con compatibilidad para catálogos viejos con precio por producto) */
  function precioDe(p, v) {
    const x = v && v.precio != null ? v.precio : p.precio;
    return typeof x === "number" && x > 0 ? x : null;
  }

  const api = { CATEGORIAS_BASE, limpiarTexto, sinAcentos, categorizar, nombreBonito, separarModelo, modeloBonito, parseNumero, precioDe, describir, armarProductos, leerFilasCaddis, slug };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.CatalogoUtils = api;
})(typeof window !== "undefined" ? window : globalThis);
