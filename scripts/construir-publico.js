/* Build de Vercel: copia a public/ solo los archivos que debe ver el navegador.
 * El código del servidor y la base de datos nunca se publican como archivos estáticos.
 */
"use strict";
const fs = require("node:fs");
const path = require("node:path");

const RAIZ = path.resolve(__dirname, "..");
const DESTINO = path.join(RAIZ, "public");
const PUBLICOS = ["index.html", "factura.html", "src/presentacion", "src/logica", "assets"];

fs.rmSync(DESTINO, { recursive: true, force: true });
for (const p of PUBLICOS) {
  const origen = path.join(RAIZ, p);
  if (fs.existsSync(origen)) fs.cpSync(origen, path.join(DESTINO, p), { recursive: true });
}
console.log("Archivos públicos copiados a public/: " + PUBLICOS.join(", "));
