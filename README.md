# Catálogo mayorista de accesorios para celulares

Sitio estático (HTML + CSS + JS, sin servidor). El cliente arma su pedido en el carrito y al confirmar se abre **WhatsApp** con el detalle listo para enviar. No hay pagos online.

## Cómo editarlo

| Qué querés cambiar | Archivo |
|---|---|
| Nombre de la empresa, número de WhatsApp, dirección, horario, compra mínima | `js/config.js` |
| Productos y categorías (precio, foto, descripción, mínimo, stock) | `js/productos.js` |
| Colores y diseño | `css/estilos.css` (variables al principio) |

### Número de WhatsApp
En `js/config.js`, campo `whatsapp`: solo números, con código de país, **sin 0 ni 15**.
Ejemplo Argentina `11 15 1234-5678` → `"5491112345678"`.

### Fotos
Copiá la imagen en `img/productos/` (idealmente cuadrada, JPG, menos de 300 KB) y poné la ruta en el producto:
```js
imagen: "img/productos/cargador-20w.jpg",
```
Si no tiene foto, se muestra un ícono de la categoría.

## Probarlo
Abrí `index.html` con doble clic en el navegador.

## Publicarlo gratis
- **GitHub Pages**: Settings → Pages → Branch `main` / carpeta raíz.
- **Netlify**: arrastrá la carpeta del proyecto a https://app.netlify.com/drop

La página anterior (Straat Clothes) quedó guardada en `anterior/`.
