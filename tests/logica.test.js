/* Ejecuta en Node los mismos casos de lógica que muestra tests/index.html en el navegador. */
"use strict";
const { test } = require("node:test");
require("../src/logica/reglas.js");
require("./pruebas.js");

for (const r of globalThis.GT.pruebas.ejecutar()) {
  test(`${r.id} · ${r.historia}: ${r.pasos}`, () => {
    if (r.estado !== "Aprobado") throw new Error(r.obtenido);
  });
}
