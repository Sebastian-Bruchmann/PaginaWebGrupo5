/* Genera data/catalogo.js a partir del Excel exportado de Caddis.
   Uso:  node herramientas/importar-excel.js ruta/al/archivo.xlsx
   (requiere: npm install xlsx)
   Solo toma artículos con Stock Caddis > 0. */
const path = require("path");
const fs = require("fs");
const XLSX = require("xlsx");
const U = require("../js/catalogo-utils.js");

const archivo = process.argv[2];
if (!archivo) { console.error("Uso: node herramientas/importar-excel.js archivo.xlsx"); process.exit(1); }

const wb = XLSX.readFile(archivo);
const hoja = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: null, raw: false });
const filas = U.leerFilasCaddis(hoja).filter((f) => f.stock > 0);
const productos = U.armarProductos(filas);

const catalogo = {
  config: {
    nombreEmpresa: "Geo Mayorista",
    eslogan: "Accesorios para celulares por mayor",
    whatsapp: "5493513111191",
    direccion: "",
    horario: "",
    instagram: "",
    compraMinima: 0,
    mostrarStock: false,
    moneda: "ARS",
    github: { owner: "Sebastian-Bruchmann", repo: "PaginaWebGrupo5", branch: "main" },
  },
  categorias: U.CATEGORIAS_BASE,
  productos,
  actualizado: new Date().toISOString(),
};

const salida = path.join(__dirname, "..", "data", "catalogo.js");
fs.writeFileSync(salida, "/* Catálogo generado. Editalo desde admin.html */\nwindow.CATALOGO = " + JSON.stringify(catalogo, null, 1) + ";\n");
const variantes = productos.reduce((s, p) => s + p.variantes.length, 0);
console.log(`Artículos con stock: ${filas.length} -> ${productos.length} productos (${variantes} variantes)`);
const porCat = {};
productos.forEach((p) => (porCat[p.categoria] = (porCat[p.categoria] || 0) + 1));
console.log(porCat);
