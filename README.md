# Geo Mayorista — Catálogo de accesorios para celulares

Sitio estático (HTML + CSS + JS). El cliente arma su pedido y al confirmar se abre **WhatsApp** con el detalle. No hay pagos online.

## Panel de edición → `admin.html`
Desde ahí se editan precios, fotos, nombres, descripciones, categorías, modelos, stock y datos de la empresa.

- **Precios:** cada modelo/código tiene su precio. Si todos los modelos de un producto valen lo mismo se editan directo en la lista (Enter pasa al siguiente); si no, desde ✏️ Editar. Botón **％ Ajustar precios** para aumentos masivos.
- **Fotos:** en cada producto, *🔍 Buscar foto en Google* → clic derecho → *Copiar imagen* → volver y **Ctrl+V**. También se puede subir desde la compu.
- **Importar Excel:** subí el Excel de Caddis (Codigo, Stock Caddis, Articulo) para actualizar stock, agregar lo nuevo y ocultar lo que está en 0. Subí el Excel de precios (Codigo, Precio Venta) para actualizar precios por código. No se pierden fotos ni descripciones.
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
| `herramientas/importar-excel.js` | Regenera el catálogo desde cero (`npm install xlsx` y `node herramientas/importar-excel.js stock.xlsx precios.xlsx`). **Borra precios y fotos cargados**: para actualizar usar el panel. |

## Dónde está publicada
- **Vercel (principal):** https://geo-mayorista.vercel.app — se actualiza sola con cada cambio en `master`.
- **Panel:** https://geo-mayorista.vercel.app/admin.html — abre una página de login (`login.html`). La sesión dura **30 minutos**; después vuelve a pedir los datos (los cambios sin publicar quedan guardados en el navegador). El control lo hace `middleware.js`. Usuario y contraseña se cambian en Vercel → proyecto *geo-mayorista* → Settings → Environment Variables (`ADMIN_USER`, `ADMIN_PASSWORD`) y después hay que volver a desplegar (Deployments → Redeploy). Cambiar la contraseña cierra todas las sesiones abiertas.
- **Diseño:** `css/glass.css` (paleta del logo, vidrio, animaciones) y `js/efectos.js` (destellos, brillos y chispas) se usan en la web, el panel y el login. El logo está en `img/logo.png`.
- **GitHub Pages (secundaria):** https://sebastian-bruchmann.github.io/PaginaWebGrupo5/ — el panel ahí redirige al de Vercel.

## Publicar gratis con GitHub Pages
Settings → Pages → Branch `master` / carpeta raíz. La web queda en `https://<usuario>.github.io/<repositorio>/` y el panel en `.../admin.html`.

La página anterior (Straat Clothes) quedó en `anterior/`.
