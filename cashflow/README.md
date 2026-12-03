# Cash Flow · Egresos

Página web para seguir los egresos del mes día por día. Se abre directo en el navegador: no necesita servidor ni instalación.

## Uso

1. Abrí `index.html`.
2. **Importar Excel**: elegí la planilla de egresos. Tiene que estar armada en bloques por categoría:

   | Categoría | vencimientos | $ monto | nota (opcional) |
   |-----------|--------------|---------|-----------------|
   | concepto  | 11           | 376627  |                 |
   | TOTAL     |              | …       |                 |

   - Si en el día dice algo como "9 y 14", el monto se divide en cuotas iguales, una por día.
   - Los gastos sin día quedan en "Sin fecha" hasta que se les asigne uno.
   - Las filas sin monto no se importan.
3. **Gastos del día**: calendario y lista de lo que hay que pagar cada día.
   - Pagado completo → tachado en verde.
   - Pago parcial → violeta, con lo que ya se pagó.
   - Si un gasto no se paga o queda un saldo, pasa solo al día siguiente como **prioritario (amarillo)**.
   - Desde el 5.º día de atraso pasa a **ultra prioritario (rojo)**.
4. **Por categoría**: total, pagado y restante de cada categoría. En **Imprevistos** se puede cargar un gasto extra al momento.
5. **Gasto general**: el saldo que queda por pagar baja con cada pago hasta llegar a 0, y el monto original del mes sigue a la vista.

## Datos

Los datos quedan guardados solo en el navegador (localStorage). Desde ⚙ Ajustes podés descargar una copia de seguridad, restaurarla en otra computadora o empezar el mes siguiente (se mantienen los gastos fijos y se borran los pagos y los imprevistos).

Para leer el Excel se usa [SheetJS](https://sheetjs.com/) (`vendor/xlsx.full.min.js`, licencia Apache 2.0).
