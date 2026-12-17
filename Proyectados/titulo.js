// Título de la pestaña animado: escribe "Proyectados", lo borra y escribe "Vamos por más 🚀".
(function () {
  var frases = ["Proyectados", "Vamos por más 🚀"];
  var i = 0, n = 0, borrando = false;
  function paso() {
    var f = Array.from(frases[i]);
    if (!borrando) {
      n++;
      document.title = f.slice(0, n).join("") || "\u200b";
      if (n >= f.length) { borrando = true; return setTimeout(paso, 2200); }
      return setTimeout(paso, 120);
    }
    n--;
    document.title = f.slice(0, n).join("") || "\u200b";
    if (n <= 0) { borrando = false; i = (i + 1) % frases.length; return setTimeout(paso, 350); }
    setTimeout(paso, 60);
  }
  setTimeout(paso, 1500);
})();
