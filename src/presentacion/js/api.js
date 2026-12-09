/* Cliente de la API — Gessler Track
 * Única puerta de la interfaz hacia el servidor. La sesión viaja en una cookie HttpOnly.
 */
(function (global) {
  "use strict";
  async function pedir(metodo, url, cuerpo) {
    const op = { method: metodo, credentials: "same-origin", headers: { Accept: "application/json" } };
    if (metodo !== "GET") { op.headers["Content-Type"] = "application/json"; op.body = JSON.stringify(cuerpo || {}); }
    let r;
    try { r = await fetch(url, op); } catch (e) {
      throw Object.assign(new Error("No hay conexión con el servidor."), { estado: 0, errores: ["No hay conexión con el servidor."] });
    }
    let datos = null;
    try { datos = await r.json(); } catch (e) { /* respuesta sin cuerpo JSON */ }
    if (!r.ok) {
      const msg = (datos && datos.error) || "Error " + r.status;
      throw Object.assign(new Error(msg), { estado: r.status, errores: (datos && datos.errores) || [msg] });
    }
    return datos;
  }
  global.GT = global.GT || {};
  global.GT.api = {
    get: u => pedir("GET", u),
    post: (u, c) => pedir("POST", u, c),
    put: (u, c) => pedir("PUT", u, c)
  };
})(window);
