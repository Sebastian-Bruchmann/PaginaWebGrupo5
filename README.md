# Geo Mayorista — Catálogo de accesorios para celulares

Sitio estático (HTML + CSS + JS). El cliente arma su pedido y al confirmar se abre **WhatsApp** con el detalle. No hay pagos online.

## Panel de edición → `admin.html`
Desde ahí se editan precios, fotos, nombres, descripciones, categorías, modelos, stock y datos de la empresa.

- **Precios:** se cargan directo en la lista (Enter pasa al siguiente). Botón **％ Ajustar precios** para aumentos masivos.
- **Fotos:** en cada producto, *🔍 Buscar foto en Google* → clic derecho → *Copiar imagen* → volver y **Ctrl+V**. También se puede subir desde la compu.
- **Importar Excel:** subí el Excel de Caddis (Codigo, Stock Caddis, Articulo y opcional Precio). Actualiza stock, agrega lo nuevo y oculta lo que está en 0, sin perder lo cargado.
- **Vista previa:** muestra la web con los cambios antes de publicarlos.
- **Publicar:** sube los cambios a GitHub y la web se actualiza en 1–2 minutos. La primera vez hay que pegar un token en la pestaña **Conexión** (ahí están los pasos).

Los cambios sin publicar quedan guardados en el navegador hasta que se publiquen o descarten.

## Archivos
| Archivo | Qué es |
|---|---|
| `data/catalogo.js` | Todos los productos, categorías y datos de la empresa (lo escribe el panel) |
| `img/productos/` | Fotos subidas desde el panel |
| `js/app.js` | Web pública |
| `js/admin.js` | Panel de edición |
| `js/catalogo-utils.js` | Categorización y agrupado de modelos (compartido) |
| `herramientas/importar-excel.js` | Regenera el catálogo desde cero a partir del Excel (`npm install xlsx` y `node herramientas/importar-excel.js archivo.xlsx`). **Borra precios y fotos cargados**: para actualizar usar el panel. |

## Publicar gratis con GitHub Pages
Settings → Pages → Branch `main` / carpeta raíz. La web queda en `https://<usuario>.github.io/<repositorio>/` y el panel en `.../admin.html`.

La página anterior (Straat Clothes) quedó en `anterior/`.
