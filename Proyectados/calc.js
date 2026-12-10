/* Cálculo compartido entre la página de vendedores y la del admin. */

/* ---------- Horario del local ----------
   Lunes a viernes: 2 turnos (mañana 9 a 14:15, tarde 14:15 a 19:30).
   Sábado: 1 turno (9 a 14). Domingo y feriados: cerrado.
   Cada turno pesa lo mismo: el sábado es un turno, igual que una mañana. */
var TURNOS_SEMANA = [
  { nombre: "Mañana", desde: [9, 0], hasta: [14, 15], label: "9 a 14:15 h" },
  { nombre: "Tarde", desde: [14, 15], hasta: [19, 30], label: "14:15 a 19:30 h" }
];
var TURNOS_SABADO = [{ nombre: "Sábado", desde: [9, 0], hasta: [14, 0], label: "9 a 14 h" }];
/* Feriados (días que el local no abre). Los carga el encargado acá, para todos.
   Formato "AAAA-MM-DD". */
var FERIADOS = ["2026-12-08", "2026-12-25"];
var DOW = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
var MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

var fmt = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 0 });
function money(n) { return "$ " + fmt.format(Math.round(n)); }
function ops(n) { n = Math.round(n * 10) / 10; return n.toLocaleString("es-AR") + (n === 1 ? " Op" : " Op"); }
function pct(n) { return (Math.round(n * 10) / 10).toLocaleString("es-AR") + " %"; }
function parseMoney(s) {
  s = String(s || "").replace(/[^\d,.\-]/g, "");
  if (!s) return NaN;
  // formato argentino: punto = miles, coma = decimales
  s = s.replace(/\./g, "").replace(",", ".");
  return parseFloat(s);
}
function pad(n) { return (n < 10 ? "0" : "") + n; }
function isoDate(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
function monthKey(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1); }
function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }

/* ---------- Cálculo de turnos ---------- */
function turnosDelDia(d, feriados) {
  if (feriados.indexOf(isoDate(d)) >= 0) return [];
  var w = d.getDay();
  if (w === 0) return [];
  return w === 6 ? TURNOS_SABADO : TURNOS_SEMANA;
}
function at(d, hm) { return new Date(d.getFullYear(), d.getMonth(), d.getDate(), hm[0], hm[1]); }

function calcular(mk, m, now) {
  var y = +mk.slice(0, 4), mo = +mk.slice(5, 7) - 1;
  var last = new Date(y, mo + 1, 0).getDate();
  var dias = [], total = 0, pasados = 0, restantes = 0;
  for (var i = 1; i <= last; i++) {
    var d = new Date(y, mo, i);
    var ts = turnosDelDia(d, FERIADOS).map(function (t) {
      var a = at(d, t.desde), b = at(d, t.hasta);
      var avance = now >= b ? 1 : now <= a ? 0 : (now - a) / (b - a);
      return { t: t, avance: avance, terminado: now >= b };
    });
    ts.forEach(function (x) { total++; pasados += x.avance; if (!x.terminado) restantes++; });
    dias.push({ d: d, turnos: ts });
  }
  // Acc en pesos: por turno redondeado para arriba a la centena.
  // Op en operaciones: por turno redondeado para arriba a 1 decimal.
  // Así el día = turno × cantidad de turnos, sin diferencias.
  function met(objetivo, vendido, paso) {
    objetivo = objetivo || 0; vendido = vendido || 0;
    var falta = Math.max(0, objetivo - vendido);
    return { objetivo: objetivo, vendido: vendido, falta: falta,
      porTurno: restantes > 0 ? Math.ceil(falta / restantes / paso - 1e-9) * paso : 0,
      avance: objetivo > 0 ? vendido / objetivo : 0,
      proyeccion: pasados > 0 ? vendido / pasados * total : 0 };
  }
  return { dias: dias, total: total, pasados: pasados, restantes: restantes,
    esperado: total > 0 ? pasados / total : 0,   // % del mes que ya pasó (en turnos)
    acc: met(m.objetivo, m.vendido, 100), op: met(m.objOp, m.vendOp, 0.1) };
}
