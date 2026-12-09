/* Función de Vercel: atiende todas las rutas /api/* (vercel.json las reescribe hacia aquí).
 * La instancia de la aplicación se reutiliza entre peticiones mientras la función siga activa.
 */
"use strict";
const { crearApp } = require("../src/servidor/servidor.js");

let app;
module.exports = (req, res) => {
  app = app || crearApp();
  return app.atender(req, res);
};
