/* Servidor HTTP — Gessler Track
 * API JSON + archivos estáticos, solo con módulos de Node.js (sin dependencias).
 * Cada ruta declara el permiso que exige; el control de acceso se aplica aquí, no en el navegador.
 * Uso: npm start   (variables en .env; ver .env.example)
 */
"use strict";
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const repositorio = require("../persistencia/repositorio");
const auth = require("./autenticacion");
const chatbot = require("./chatbot");
const L = globalThis.GT.logica;

const RAIZ = path.resolve(__dirname, "..", "..");
/* Solo estas rutas se sirven como archivos; el código del servidor y la base de datos quedan fuera. */
const PUBLICOS = ["index.html", "factura.html", "src/presentacion", "src/logica", "assets", "tests/index.html", "tests/pruebas.js"];
const TIPOS = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".ico": "image/x-icon", ".json": "application/json" };
const CSP = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";
const MAX_CUERPO = 256 * 1024;

class ErrorHttp extends Error {
  constructor(estado, mensaje, errores) { super(mensaje); this.estado = estado; this.errores = errores || [mensaje]; }
}

/* Conversión segura de datos de entrada */
const texto = (v, max = 200) => (v === undefined || v === null ? "" : String(v)).trim().slice(0, max);
const numero = v => (typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN);
const idOpcional = v => (v === undefined || v === null || v === "" ? null : numero(v));

function crearApp(op = {}) {
  const env = op.env || process.env;
  const repo = repositorio.crear(op.rutaDb || env.DB_RUTA || path.join(RAIZ, "datos", "gessler.db"),
    { hash: auth.hashClave, claveDemo: env.CLAVE_INICIAL || "Gessler2026" });
  const sembrado = repo.sembrar();
  const cfgChat = chatbot.configuracion(env);
  const fetchChat = op.fetchChat || globalThis.fetch;
  const cookieSegura = env.COOKIE_SEGURA === "1";
  const limitador = auth.crearLimitador();
  const usoChat = new Map();
  const rutas = [];

  function ruta(metodo, patron, permiso, fn) {
    rutas.push({ metodo, permiso, fn, re: new RegExp("^" + patron.replace(/:(\w+)/g, "(?<$1>\\d+)") + "$") });
  }
  const ver = (u, a) => L.puede(u.rol, a);

  /* ---------- Sesión ---------- */
  const sesionPublica = u => Object.assign({}, u, { permisos: L.PERMISOS[u.rol] || [] });

  ruta("POST", "/api/login", null, c => {
    if (limitador.bloqueado(c.ip)) throw new ErrorHttp(429, "Demasiados intentos fallidos. Espera unos minutos e intenta de nuevo.");
    const usuario = texto(c.cuerpo.usuario, 60), clave = typeof c.cuerpo.clave === "string" ? c.cuerpo.clave.slice(0, 200) : "";
    const u = usuario ? repo.usuarioPorNombre(usuario) : null;
    const valida = auth.verificarClave(clave, u ? u.clave : auth.HASH_FALSO);
    if (!u || !valida || !u.activo) {
      limitador.fallo(c.ip);
      throw new ErrorHttp(401, "Usuario o contraseña incorrectos.");
    }
    limitador.exito(c.ip);
    const s = repo.crearSesion(u.id);
    c.res.setHeader("Set-Cookie", auth.cookieSesion(s.token, s.maxAge, cookieSegura));
    return sesionPublica(repo.publico(u));
  });
  ruta("POST", "/api/logout", null, c => {
    repo.cerrarSesion(c.token);
    c.res.setHeader("Set-Cookie", auth.cookieSesion("", 0, cookieSegura));
    return { ok: true };
  });
  ruta("GET", "/api/sesion", "sesion", c => sesionPublica(c.usuario));
  ruta("POST", "/api/clave", "sesion", c => {
    const u = repo.usuarioPorId(c.usuario.id);
    if (!auth.verificarClave(String(c.cuerpo.actual || ""), u.clave)) throw new ErrorHttp(400, "La contraseña actual no es correcta.");
    if (c.cuerpo.actual === c.cuerpo.nueva) throw new ErrorHttp(400, "La nueva contraseña debe ser diferente de la actual.");
    repo.cambiarClave(u.id, typeof c.cuerpo.nueva === "string" ? c.cuerpo.nueva : "", auth.hashClave, c.token);
    return { ok: true };
  });

  /* ---------- Empresa ---------- */
  ruta("GET", "/api/empresa", "sesion", () => repo.empresa());
  ruta("PUT", "/api/empresa", "configurar_empresa", c => {
    const d = {};
    Object.keys(repositorio.EMPRESA).forEach(k => { if (c.cuerpo[k] !== undefined) d[k] = texto(c.cuerpo[k], 300); });
    if (d.factura_prefijo !== undefined) d.factura_prefijo = d.factura_prefijo.toUpperCase();
    return repo.guardarEmpresa(Object.assign(repo.empresa(), d));
  });

  /* ---------- Proyectos ---------- */
  function vistaProyecto(p, u) {
    if (!ver(u, "ver_pagos")) { p.tot = 0; p.pag = []; p.log = p.log.filter(l => !/^Pago registrado/.test(l[0])); }
    if (!ver(u, "ver_equipo")) p.log = []; // la bitácora es interna del equipo
    return p;
  }
  ruta("GET", "/api/proyectos", ["ver_equipo", "ver_cliente"], c =>
    (ver(c.usuario, "ver_equipo") ? repo.listarProyectos() : repo.listarProyectos(c.usuario.cliente)).map(p => vistaProyecto(p, c.usuario)));
  ruta("POST", "/api/proyectos", "crear_proyecto", c => repo.crearProyecto({
    cliente: texto(c.cuerpo.cliente), ciudad: texto(c.cuerpo.ciudad, 80), descripcion: texto(c.cuerpo.descripcion),
    responsable: texto(c.cuerpo.responsable, 80), entrega: texto(c.cuerpo.entrega, 10),
    total: numero(c.cuerpo.total) || 0, anticipo: numero(c.cuerpo.anticipo) || 0
  }));
  ruta("POST", "/api/proyectos/:id/estado", "cambiar_estado", c =>
    vistaProyecto(existe(repo.cambiarEstado(c.id, texto(c.cuerpo.estado, 20), texto(c.cuerpo.comentario))), c.usuario));
  ruta("POST", "/api/proyectos/:id/pagos", "registrar_pago", c =>
    existe(repo.registrarPago(c.id, texto(c.cuerpo.concepto, 80), numero(c.cuerpo.monto))));

  /* ---------- Inventario ---------- */
  const datosProducto = b => ({
    codigo: texto(b.codigo, 30).toUpperCase(), nombre: texto(b.nombre), tipo: texto(b.tipo, 20), precio: numero(b.precio),
    iva: numero(b.iva), stock: numero(b.stock), stockMin: numero(b.stockMin), activo: b.activo !== false
  });
  ruta("GET", "/api/productos", ["ver_inventario", "emitir_factura"], () => repo.listarProductos());
  ruta("POST", "/api/productos", "gestionar_inventario", c => repo.crearProducto(datosProducto(c.cuerpo), c.usuario.usuario));
  ruta("PUT", "/api/productos/:id", "gestionar_inventario", c => existe(repo.actualizarProducto(c.id, datosProducto(c.cuerpo))));
  ruta("GET", "/api/productos/:id/movimientos", "ver_inventario", c => { existe(repo.obtenerProducto(c.id)); return repo.listarMovimientos(c.id); });
  ruta("POST", "/api/productos/:id/movimientos", "gestionar_inventario", c =>
    existe(repo.registrarMovimiento(c.id, texto(c.cuerpo.tipo, 20), numero(c.cuerpo.cantidad), texto(c.cuerpo.motivo), c.usuario.usuario)));

  /* ---------- Facturas ---------- */
  const propia = (f, u) => ver(u, "emitir_factura") || (u.cliente && f.cliente.toLowerCase() === u.cliente.toLowerCase());
  ruta("GET", "/api/facturas", "ver_facturas", c =>
    ver(c.usuario, "emitir_factura") ? repo.listarFacturas() : repo.listarFacturas(c.usuario.cliente));
  ruta("GET", "/api/facturas/:id", "ver_facturas", c => {
    const f = repo.obtenerFactura(c.id);
    if (!f || !propia(f, c.usuario)) throw new ErrorHttp(404, "Factura no encontrada.");
    return f;
  });
  ruta("POST", "/api/facturas", "emitir_factura", c => {
    const b = c.cuerpo, items = Array.isArray(b.items) ? b.items.slice(0, 100) : [];
    return repo.crearFactura({
      cliente: texto(b.cliente), documento: texto(b.documento, 60), direccion: texto(b.direccion), correo: texto(b.correo, 120),
      proyectoId: idOpcional(b.proyectoId), notas: texto(b.notas, 1000),
      items: items.map(it => ({ productoId: idOpcional(it && it.productoId), descripcion: texto(it && it.descripcion),
        cantidad: numero(it && it.cantidad), precio: numero(it && it.precio), iva: numero(it && it.iva) }))
    }, c.usuario.usuario);
  });
  ruta("POST", "/api/facturas/:id/anular", "anular_factura", c => existe(repo.anularFactura(c.id, texto(c.cuerpo.motivo), c.usuario.usuario)));

  /* ---------- Usuarios ---------- */
  const datosUsuario = b => ({ usuario: texto(b.usuario, 30), nombre: texto(b.nombre, 80), rol: texto(b.rol, 20),
    cliente: texto(b.cliente), clave: typeof b.clave === "string" ? b.clave.slice(0, 200) : "", activo: b.activo !== false });
  ruta("GET", "/api/usuarios", "gestionar_usuarios", () => repo.listarUsuarios());
  ruta("POST", "/api/usuarios", "gestionar_usuarios", c => repo.crearUsuario(datosUsuario(c.cuerpo), auth.hashClave));
  ruta("PUT", "/api/usuarios/:id", "gestionar_usuarios", c =>
    existe(repo.actualizarUsuario(c.id, datosUsuario(c.cuerpo), auth.hashClave, c.usuario)));

  /* ---------- Chatbot ---------- */
  ruta("GET", "/api/chat/estado", "usar_chat", () => ({ activo: cfgChat.activo, proveedor: cfgChat.activo ? cfgChat.proveedor : "" }));
  ruta("POST", "/api/chat", "usar_chat", async c => {
    const ahora = Date.now(), uso = (usoChat.get(c.usuario.id) || []).filter(t => t > ahora - 60000);
    if (uso.length >= 15) throw new ErrorHttp(429, "Has enviado muchas preguntas seguidas. Espera un minuto.");
    uso.push(ahora); usoChat.set(c.usuario.id, uso);
    const r = await chatbot.responder({ cfg: cfgChat, repo, usuario: c.usuario, mensajes: c.cuerpo.mensajes, fetchFn: fetchChat });
    if (r.error) throw new ErrorHttp(r.estado, r.error);
    return { texto: r.texto };
  });

  function existe(x) { if (!x) throw new ErrorHttp(404, "No encontrado."); return x; }

  /* ---------- Infraestructura HTTP ---------- */
  function enviar(res, estado, cuerpo) {
    res.writeHead(estado, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    res.end(JSON.stringify(cuerpo));
  }
  function leerCuerpo(req) {
    return new Promise((ok, mal) => {
      let n = 0; const partes = [];
      req.on("data", d => { n += d.length; if (n > MAX_CUERPO) { mal(new ErrorHttp(413, "La solicitud es demasiado grande.")); req.destroy(); } else partes.push(d); });
      req.on("end", () => {
        const t = Buffer.concat(partes).toString("utf8");
        if (!t) return ok({});
        try { const v = JSON.parse(t); ok(v && typeof v === "object" && !Array.isArray(v) ? v : {}); }
        catch (e) { mal(new ErrorHttp(400, "El cuerpo de la solicitud no es JSON válido.")); }
      });
      req.on("error", mal);
    });
  }
  function estatico(req, res, url) {
    if (req.method !== "GET" && req.method !== "HEAD") return enviar(res, 405, { error: "Método no permitido." });
    let rel;
    try { rel = decodeURIComponent(url.pathname).replace(/^\/+/, "") || "index.html"; } catch (e) { rel = ""; }
    const abs = path.resolve(RAIZ, rel), relNorm = path.relative(RAIZ, abs).split(path.sep).join("/");
    const permitido = rel && !relNorm.startsWith("..") && !path.isAbsolute(relNorm) &&
      PUBLICOS.some(p => relNorm === p || relNorm.startsWith(p + "/"));
    fs.stat(abs, (err, st) => {
      if (!permitido || err || !st.isFile()) { res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }); return res.end("No encontrado"); }
      const cab = { "Content-Type": TIPOS[path.extname(abs).toLowerCase()] || "application/octet-stream", "Cache-Control": "no-cache" };
      if (!relNorm.startsWith("tests/")) cab["Content-Security-Policy"] = CSP; // la página de pruebas usa un script en línea
      res.writeHead(200, cab);
      if (req.method === "HEAD") return res.end();
      fs.createReadStream(abs).pipe(res);
    });
  }

  async function manejar(req, res) {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "same-origin");
    res.setHeader("X-Frame-Options", "DENY");
    const url = new URL(req.url, "http://localhost");
    if (!url.pathname.startsWith("/api/")) return estatico(req, res, url);
    try {
      let m = null;
      const r = rutas.find(x => x.metodo === req.method && (m = x.re.exec(url.pathname)));
      if (!r) throw new ErrorHttp(rutas.some(x => x.re.test(url.pathname)) ? 405 : 404, "Ruta no encontrada.");
      // Protección CSRF: las escrituras deben ser JSON (un formulario de otro sitio no puede enviarlo con cookies SameSite=Strict).
      if (req.method !== "GET" && !/^application\/json\b/i.test(req.headers["content-type"] || ""))
        throw new ErrorHttp(415, "Las solicitudes deben enviarse como JSON.");
      const token = auth.leerCookie(req, auth.COOKIE);
      const usuario = repo.usuarioPorSesion(token);
      if (r.permiso !== null) {
        if (!usuario) throw new ErrorHttp(401, "Tu sesión terminó. Inicia sesión de nuevo.");
        const req_ = Array.isArray(r.permiso) ? r.permiso : [r.permiso];
        if (r.permiso !== "sesion" && !req_.some(p => ver(usuario, p))) throw new ErrorHttp(403, "No tienes permiso para esta acción.");
      }
      const cuerpo = req.method === "GET" ? {} : await leerCuerpo(req);
      const c = { req, res, url, usuario, token, cuerpo, ip: req.socket.remoteAddress || "", id: m.groups ? Number(m.groups.id) : null };
      enviar(res, 200, await r.fn(c));
    } catch (e) {
      if (e instanceof ErrorHttp) return enviar(res, e.estado, { error: e.message, errores: e.errores });
      if (e.errores) return enviar(res, 400, { error: e.message, errores: e.errores });
      console.error(e);
      enviar(res, 500, { error: "Error interno del servidor." });
    }
  }

  const servidor = http.createServer((req, res) => { manejar(req, res).catch(e => { console.error(e); try { enviar(res, 500, { error: "Error interno." }); } catch (x) { /* ya enviado */ } }); });
  return { servidor, repo, sembrado, cfgChat };
}

if (require.main === module) {
  const puerto = Number(process.env.PUERTO || process.env.PORT || 3000);
  const app = crearApp();
  app.servidor.listen(puerto, () => {
    console.log(`GesslerTrack disponible en http://localhost:${puerto}`);
    if (app.sembrado) console.log(`Base de datos creada con datos de demostración. Usuarios: admin, gestor, desarrollador, sonrisa — contraseña inicial: ${process.env.CLAVE_INICIAL || "Gessler2026"} (cámbiala al ingresar).`);
    console.log(app.cfgChat.activo ? `Asistente IA activo (${app.cfgChat.proveedor}, modelo ${app.cfgChat.modelo}).` : "Asistente IA desactivado: define CHAT_API_KEY en .env para activarlo.");
  });
}

module.exports = { crearApp, ErrorHttp };
