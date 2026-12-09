/* Autenticación — Gessler Track
 * Contraseñas con scrypt (sal aleatoria por usuario), comparación en tiempo constante,
 * cookie de sesión HttpOnly y bloqueo temporal por intentos fallidos.
 */
"use strict";
const crypto = require("node:crypto");

const COOKIE = "gt_sesion";
const MAX_FALLOS = 5;
const BLOQUEO_MS = 5 * 60 * 1000;

function hashClave(clave) {
  const sal = crypto.randomBytes(16);
  const h = crypto.scryptSync(String(clave), sal, 64);
  return "scrypt$" + sal.toString("hex") + "$" + h.toString("hex");
}
function verificarClave(clave, guardado) {
  const [alg, sal, hash] = String(guardado || "").split("$");
  if (alg !== "scrypt" || !sal || !hash) return false;
  const esperado = Buffer.from(hash, "hex");
  const h = crypto.scryptSync(String(clave), Buffer.from(sal, "hex"), esperado.length);
  return crypto.timingSafeEqual(h, esperado);
}
/* Se verifica contra este hash cuando el usuario no existe, para que la respuesta tarde lo mismo. */
const HASH_FALSO = hashClave(crypto.randomBytes(16).toString("hex"));

function leerCookie(req, nombre) {
  const c = req.headers.cookie || "";
  for (const parte of c.split(";")) {
    const i = parte.indexOf("=");
    if (i > 0 && parte.slice(0, i).trim() === nombre) return decodeURIComponent(parte.slice(i + 1).trim());
  }
  return "";
}
function cookieSesion(token, maxAge, segura) {
  return `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}` + (segura ? "; Secure" : "");
}

/* Limitador de intentos de inicio de sesión por dirección IP. */
function crearLimitador() {
  const reg = new Map();
  return {
    bloqueado(ip, ahora = Date.now()) {
      const r = reg.get(ip);
      return !!(r && r.hasta > ahora);
    },
    fallo(ip, ahora = Date.now()) {
      const r = reg.get(ip) || { fallos: 0, hasta: 0 };
      r.fallos += 1;
      if (r.fallos >= MAX_FALLOS) { r.hasta = ahora + BLOQUEO_MS; r.fallos = 0; }
      reg.set(ip, r);
    },
    exito(ip) { reg.delete(ip); }
  };
}

module.exports = { COOKIE, MAX_FALLOS, BLOQUEO_MS, hashClave, verificarClave, HASH_FALSO, leerCookie, cookieSesion, crearLimitador };
