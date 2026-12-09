/* Capa de persistencia — Gessler Track
 * Base de datos relacional SQLite (módulo node:sqlite, incluido en Node.js 22.5+; sin dependencias externas).
 * Solo la usa el servidor. Las reglas de negocio vienen de la capa de lógica (GT.logica); este módulo
 * únicamente lee y escribe, y agrupa en transacciones las operaciones que tocan varias tablas.
 */
"use strict";
const { DatabaseSync } = require("node:sqlite");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
require("../logica/reglas.js");
const L = globalThis.GT.logica;

const ESQUEMA = `
CREATE TABLE IF NOT EXISTS usuarios(
  id INTEGER PRIMARY KEY, usuario TEXT NOT NULL UNIQUE COLLATE NOCASE, nombre TEXT NOT NULL, rol TEXT NOT NULL,
  clave TEXT NOT NULL, cliente TEXT, activo INTEGER NOT NULL DEFAULT 1, creado INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sesiones(
  token TEXT PRIMARY KEY, usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE, expira INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS proyectos(
  id INTEGER PRIMARY KEY, cli TEXT NOT NULL, pro TEXT NOT NULL, ciu TEXT NOT NULL, est TEXT NOT NULL,
  res TEXT NOT NULL, due INTEGER NOT NULL, tot INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS pagos(
  id INTEGER PRIMARY KEY, proyecto_id INTEGER NOT NULL REFERENCES proyectos(id) ON DELETE CASCADE,
  concepto TEXT NOT NULL, monto INTEGER NOT NULL, fecha INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS bitacora(
  id INTEGER PRIMARY KEY, proyecto_id INTEGER NOT NULL REFERENCES proyectos(id) ON DELETE CASCADE,
  texto TEXT NOT NULL, fecha INTEGER);
CREATE TABLE IF NOT EXISTS productos(
  id INTEGER PRIMARY KEY, codigo TEXT NOT NULL UNIQUE COLLATE NOCASE, nombre TEXT NOT NULL, tipo TEXT NOT NULL,
  precio INTEGER NOT NULL, iva INTEGER NOT NULL, stock INTEGER NOT NULL DEFAULT 0, stock_min INTEGER NOT NULL DEFAULT 0,
  activo INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS movimientos(
  id INTEGER PRIMARY KEY, producto_id INTEGER NOT NULL REFERENCES productos(id), tipo TEXT NOT NULL,
  cantidad INTEGER NOT NULL, stock_final INTEGER NOT NULL, motivo TEXT NOT NULL, usuario TEXT NOT NULL, fecha INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS facturas(
  id INTEGER PRIMARY KEY, numero TEXT NOT NULL UNIQUE, fecha INTEGER NOT NULL, cliente TEXT NOT NULL,
  documento TEXT NOT NULL DEFAULT '', direccion TEXT NOT NULL DEFAULT '', correo TEXT NOT NULL DEFAULT '',
  proyecto_id INTEGER REFERENCES proyectos(id), subtotal INTEGER NOT NULL, iva INTEGER NOT NULL, total INTEGER NOT NULL,
  estado TEXT NOT NULL DEFAULT 'emitida', notas TEXT NOT NULL DEFAULT '', usuario TEXT NOT NULL, anulacion TEXT);
CREATE TABLE IF NOT EXISTS factura_items(
  id INTEGER PRIMARY KEY, factura_id INTEGER NOT NULL REFERENCES facturas(id) ON DELETE CASCADE,
  producto_id INTEGER REFERENCES productos(id), descripcion TEXT NOT NULL, cantidad INTEGER NOT NULL,
  precio INTEGER NOT NULL, iva INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS config(clave TEXT PRIMARY KEY, valor TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS ix_pagos_proyecto ON pagos(proyecto_id);
CREATE INDEX IF NOT EXISTS ix_bitacora_proyecto ON bitacora(proyecto_id);
CREATE INDEX IF NOT EXISTS ix_mov_producto ON movimientos(producto_id);
CREATE INDEX IF NOT EXISTS ix_items_factura ON factura_items(factura_id);
`;

/* Datos de la empresa que aparecen en la factura; el administrador los edita desde la aplicación. */
const EMPRESA = {
  empresa_nombre: "Gessler", empresa_nit: "", empresa_direccion: "", empresa_ciudad: "", empresa_telefono: "",
  empresa_correo: "", factura_prefijo: "FV",
  factura_pie: "Documento generado por GesslerTrack. No reemplaza la factura electrónica de venta ante la DIAN."
};
const DURACION_SESION = 8 * 3600 * 1000;

/* Error de validación: lleva la lista de mensajes para mostrar al usuario. */
function invalido(errores) {
  return Object.assign(new Error(errores[0]), { errores });
}
const hashToken = t => crypto.createHash("sha256").update(String(t)).digest("hex");

function crear(ruta, opciones = {}) {
  if (ruta !== ":memory:") fs.mkdirSync(path.dirname(ruta), { recursive: true });
  const db = new DatabaseSync(ruta);
  db.exec("PRAGMA foreign_keys = ON");
  if (ruta !== ":memory:") db.exec("PRAGMA journal_mode = WAL");
  db.exec(ESQUEMA);

  const q = sql => db.prepare(sql);
  function transaccion(fn) {
    db.exec("BEGIN IMMEDIATE");
    try { const r = fn(); db.exec("COMMIT"); return r; } catch (e) { db.exec("ROLLBACK"); throw e; }
  }

  /* ---------- Configuración ---------- */
  function leerConfig(clave, defecto) {
    const r = q("SELECT valor FROM config WHERE clave = ?").get(clave);
    return r ? r.valor : defecto;
  }
  const escribirConfig = (clave, valor) =>
    q("INSERT INTO config(clave, valor) VALUES(?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor").run(clave, String(valor));
  function empresa() {
    const r = {};
    Object.keys(EMPRESA).forEach(k => { r[k] = leerConfig(k, EMPRESA[k]); });
    return r;
  }
  function guardarEmpresa(d) {
    const e = [];
    if (!String(d.empresa_nombre || "").trim()) e.push("El nombre de la empresa es obligatorio.");
    if (!/^[A-Z0-9]{1,6}$/.test(String(d.factura_prefijo || ""))) e.push("El prefijo de factura debe tener de 1 a 6 letras mayúsculas o números.");
    if (e.length) throw invalido(e);
    transaccion(() => Object.keys(EMPRESA).forEach(k => { if (d[k] !== undefined) escribirConfig(k, String(d[k]).trim().slice(0, 300)); }));
    return empresa();
  }

  /* ---------- Usuarios y sesiones ---------- */
  const aUsuario = r => r && { id: r.id, usuario: r.usuario, nombre: r.nombre, rol: r.rol, cliente: r.cliente || "", activo: !!r.activo, clave: r.clave };
  const publico = u => u && { id: u.id, usuario: u.usuario, nombre: u.nombre, rol: u.rol, cliente: u.cliente, activo: u.activo };
  const usuarioPorNombre = nombre => aUsuario(q("SELECT * FROM usuarios WHERE usuario = ?").get(String(nombre)));
  const usuarioPorId = id => aUsuario(q("SELECT * FROM usuarios WHERE id = ?").get(id));
  const listarUsuarios = () => q("SELECT * FROM usuarios ORDER BY rol, nombre").all().map(r => publico(aUsuario(r)));
  const administradoresActivos = () => q("SELECT COUNT(*) AS n FROM usuarios WHERE rol = 'administrador' AND activo = 1").get().n;

  function crearUsuario(d, hash) {
    const e = L.validarUsuario(d, true);
    if (!e.length && usuarioPorNombre(d.usuario)) e.push("Ya existe un usuario con ese nombre de usuario.");
    if (e.length) throw invalido(e);
    const r = q("INSERT INTO usuarios(usuario, nombre, rol, clave, cliente, activo, creado) VALUES(?, ?, ?, ?, ?, 1, ?)")
      .run(d.usuario.trim(), d.nombre.trim(), d.rol, hash(d.clave), d.rol === "cliente" ? d.cliente.trim() : null, Date.now());
    return publico(usuarioPorId(Number(r.lastInsertRowid)));
  }
  function actualizarUsuario(id, d, hash, quien) {
    const u = usuarioPorId(id);
    if (!u) return null;
    const nuevo = { nombre: d.nombre, rol: d.rol, cliente: d.cliente, clave: d.clave || "" };
    const e = L.validarUsuario(nuevo, false);
    const activo = d.activo !== false;
    const dejaDeSerAdmin = u.rol === "administrador" && u.activo && (nuevo.rol !== "administrador" || !activo);
    if (dejaDeSerAdmin && administradoresActivos() <= 1) e.push("Debe quedar al menos un administrador activo.");
    if (quien && quien.id === u.id && !activo) e.push("No puedes desactivar tu propia cuenta.");
    if (e.length) throw invalido(e);
    transaccion(() => {
      q("UPDATE usuarios SET nombre = ?, rol = ?, cliente = ?, activo = ? WHERE id = ?")
        .run(nuevo.nombre.trim(), nuevo.rol, nuevo.rol === "cliente" ? nuevo.cliente.trim() : null, activo ? 1 : 0, id);
      if (nuevo.clave) q("UPDATE usuarios SET clave = ? WHERE id = ?").run(hash(nuevo.clave), id);
      if (nuevo.clave || !activo || nuevo.rol !== u.rol) q("DELETE FROM sesiones WHERE usuario_id = ?").run(id);
    });
    return publico(usuarioPorId(id));
  }
  function cambiarClave(id, nueva, hash, tokenActual) {
    const e = L.validarClave(nueva);
    if (e.length) throw invalido(e);
    transaccion(() => {
      q("UPDATE usuarios SET clave = ? WHERE id = ?").run(hash(nueva), id);
      // Cierra las demás sesiones abiertas con la contraseña anterior.
      q("DELETE FROM sesiones WHERE usuario_id = ? AND token <> ?").run(id, hashToken(tokenActual || ""));
    });
  }

  function crearSesion(usuarioId) {
    const token = crypto.randomBytes(32).toString("hex"), ahora = Date.now();
    q("DELETE FROM sesiones WHERE expira < ?").run(ahora);
    q("INSERT INTO sesiones(token, usuario_id, expira) VALUES(?, ?, ?)").run(hashToken(token), usuarioId, ahora + DURACION_SESION);
    return { token, maxAge: DURACION_SESION / 1000 };
  }
  function usuarioPorSesion(token) {
    if (!token) return null;
    const r = q(`SELECT u.* FROM sesiones s JOIN usuarios u ON u.id = s.usuario_id
                 WHERE s.token = ? AND s.expira > ? AND u.activo = 1`).get(hashToken(token), Date.now());
    return r ? publico(aUsuario(r)) : null;
  }
  const cerrarSesion = token => { if (token) q("DELETE FROM sesiones WHERE token = ?").run(hashToken(token)); };

  /* ---------- Proyectos, pagos y bitácora ---------- */
  function armarProyecto(r) {
    return {
      id: r.id, cli: r.cli, pro: r.pro, ciu: r.ciu, est: r.est, res: r.res, due: r.due, tot: r.tot,
      pag: q("SELECT concepto, monto, fecha FROM pagos WHERE proyecto_id = ? ORDER BY fecha, id").all(r.id).map(x => [x.concepto, x.monto, x.fecha]),
      log: q("SELECT texto, fecha FROM bitacora WHERE proyecto_id = ? ORDER BY id DESC").all(r.id).map(x => [x.texto, x.fecha === null ? "—" : x.fecha])
    };
  }
  function obtenerProyecto(id) {
    const r = q("SELECT * FROM proyectos WHERE id = ?").get(id);
    return r ? armarProyecto(r) : null;
  }
  function listarProyectos(cliente) {
    const filas = cliente === undefined
      ? q("SELECT * FROM proyectos ORDER BY id DESC").all()
      : q("SELECT * FROM proyectos WHERE cli = ? COLLATE NOCASE ORDER BY id DESC").all(String(cliente));
    return filas.map(armarProyecto);
  }
  /* Guarda lo que la capa de lógica agregó al proyecto: estado, pagos nuevos y entradas nuevas de bitácora. */
  function sincronizar(p, antes) {
    q("UPDATE proyectos SET est = ? WHERE id = ?").run(p.est, p.id);
    p.pag.slice(antes.pagos).forEach(x => q("INSERT INTO pagos(proyecto_id, concepto, monto, fecha) VALUES(?, ?, ?, ?)").run(p.id, x[0], x[1], x[2]));
    p.log.slice(0, p.log.length - antes.log).reverse()
      .forEach(x => q("INSERT INTO bitacora(proyecto_id, texto, fecha) VALUES(?, ?, ?)").run(p.id, x[0], typeof x[1] === "number" ? x[1] : null));
  }
  function insertarProyecto(p) {
    const r = q("INSERT INTO proyectos(cli, pro, ciu, est, res, due, tot) VALUES(?, ?, ?, ?, ?, ?, ?)")
      .run(p.cli, p.pro, p.ciu, p.est, p.res, p.due, p.tot);
    p.id = Number(r.lastInsertRowid);
    sincronizar(p, { pagos: 0, log: 0 });
    return p.id;
  }
  function crearProyecto(d) {
    const e = L.validarProyecto(d);
    if (e.length) throw invalido(e);
    const id = transaccion(() => insertarProyecto(L.crearProyecto(d, 0, Date.now())));
    return obtenerProyecto(id);
  }
  function cambiarEstado(id, estado, comentario) {
    const p = obtenerProyecto(id);
    if (!p) return null;
    const e = L.validarEstado(estado);
    if (!e.length && estado === p.est) e.push("El proyecto ya está en ese estado.");
    if (e.length) throw invalido(e);
    const antes = { pagos: p.pag.length, log: p.log.length };
    transaccion(() => sincronizar(L.cambiarEstado(p, estado, comentario, Date.now()), antes));
    return obtenerProyecto(id);
  }
  function registrarPago(id, concepto, monto) {
    const p = obtenerProyecto(id);
    if (!p) return null;
    const e = L.validarPago(p, monto);
    if (e.length) throw invalido(e);
    const antes = { pagos: p.pag.length, log: p.log.length };
    transaccion(() => sincronizar(L.registrarPago(p, concepto, monto, Date.now()), antes));
    return obtenerProyecto(id);
  }

  /* ---------- Inventario ---------- */
  const aProducto = r => r && { id: r.id, codigo: r.codigo, nombre: r.nombre, tipo: r.tipo, precio: r.precio, iva: r.iva, stock: r.stock, stockMin: r.stock_min, activo: !!r.activo };
  const obtenerProducto = id => aProducto(q("SELECT * FROM productos WHERE id = ?").get(id));
  const listarProductos = () => q("SELECT * FROM productos ORDER BY activo DESC, nombre").all().map(aProducto);

  function movimiento(prod, tipo, cantidad, motivo, usuario) {
    const final = L.stockTras(prod, tipo, cantidad);
    q("UPDATE productos SET stock = ? WHERE id = ?").run(final, prod.id);
    q("INSERT INTO movimientos(producto_id, tipo, cantidad, stock_final, motivo, usuario, fecha) VALUES(?, ?, ?, ?, ?, ?, ?)")
      .run(prod.id, tipo, cantidad, final, motivo, usuario, Date.now());
    prod.stock = final;
  }
  function crearProducto(d, usuario) {
    const e = L.validarProducto(d, true);
    if (!e.length && q("SELECT id FROM productos WHERE codigo = ?").get(d.codigo.trim())) e.push("Ya existe un producto con ese código.");
    if (e.length) throw invalido(e);
    const id = transaccion(() => {
      const fis = d.tipo === "producto";
      const r = q("INSERT INTO productos(codigo, nombre, tipo, precio, iva, stock, stock_min, activo) VALUES(?, ?, ?, ?, ?, 0, ?, 1)")
        .run(d.codigo.trim(), d.nombre.trim(), d.tipo, d.precio, d.iva, fis ? d.stockMin : 0);
      const id = Number(r.lastInsertRowid);
      if (fis && d.stock > 0) movimiento(obtenerProducto(id), "entrada", d.stock, "Inventario inicial", usuario);
      return id;
    });
    return obtenerProducto(id);
  }
  function actualizarProducto(id, d) {
    const p = obtenerProducto(id);
    if (!p) return null;
    const datos = Object.assign({}, d, { tipo: p.tipo }); // el tipo no cambia: el historial de stock depende de él
    const e = L.validarProducto(datos, false);
    const otro = q("SELECT id FROM productos WHERE codigo = ?").get(String(d.codigo || "").trim());
    if (!e.length && otro && otro.id !== id) e.push("Ya existe un producto con ese código.");
    if (e.length) throw invalido(e);
    q("UPDATE productos SET codigo = ?, nombre = ?, precio = ?, iva = ?, stock_min = ?, activo = ? WHERE id = ?")
      .run(datos.codigo.trim(), datos.nombre.trim(), datos.precio, datos.iva, p.tipo === "producto" ? datos.stockMin : 0, datos.activo === false ? 0 : 1, id);
    return obtenerProducto(id);
  }
  function registrarMovimiento(id, tipo, cantidad, motivo, usuario) {
    const p = obtenerProducto(id);
    if (!p) return null;
    const e = L.validarMovimiento(p, tipo, cantidad);
    if (e.length) throw invalido(e);
    transaccion(() => movimiento(p, tipo, cantidad, String(motivo || "").trim() || L.TIPOS_MOVIMIENTO[tipo], usuario));
    return obtenerProducto(id);
  }
  const listarMovimientos = id =>
    q("SELECT tipo, cantidad, stock_final AS stockFinal, motivo, usuario, fecha FROM movimientos WHERE producto_id = ? ORDER BY id DESC LIMIT 200").all(id);

  /* ---------- Facturas ---------- */
  const aFactura = r => r && {
    id: r.id, numero: r.numero, fecha: r.fecha, cliente: r.cliente, documento: r.documento, direccion: r.direccion,
    correo: r.correo, proyectoId: r.proyecto_id, subtotal: r.subtotal, iva: r.iva, total: r.total, estado: r.estado,
    notas: r.notas, usuario: r.usuario, anulacion: r.anulacion || ""
  };
  function listarFacturas(cliente) {
    const filas = cliente === undefined
      ? q("SELECT * FROM facturas ORDER BY id DESC").all()
      : q("SELECT * FROM facturas WHERE cliente = ? COLLATE NOCASE ORDER BY id DESC").all(String(cliente));
    return filas.map(aFactura);
  }
  function obtenerFactura(id) {
    const f = aFactura(q("SELECT * FROM facturas WHERE id = ?").get(id));
    if (!f) return null;
    f.items = q("SELECT producto_id AS productoId, descripcion, cantidad, precio, iva FROM factura_items WHERE factura_id = ? ORDER BY id").all(id)
      .map(x => Object.assign({}, x));
    f.lineas = L.calcularFactura(f.items).lineas;
    return f;
  }
  function crearFactura(d, usuario) {
    const id = transaccion(() => {
      const productos = {};
      (Array.isArray(d.items) ? d.items : []).forEach(it => {
        if (it.productoId !== null && it.productoId !== undefined && !productos[it.productoId]) {
          const p = obtenerProducto(it.productoId);
          if (p) productos[p.id] = p;
        }
      });
      const e = L.validarFactura(d, productos);
      if (d.proyectoId !== null && d.proyectoId !== undefined && !q("SELECT id FROM proyectos WHERE id = ?").get(d.proyectoId))
        e.push("El proyecto asociado no existe.");
      if (e.length) throw invalido(e);
      const c = L.calcularFactura(d.items);
      const prefijo = leerConfig("factura_prefijo", EMPRESA.factura_prefijo);
      const n = Number(leerConfig("factura_siguiente:" + prefijo, "1"));
      const numero = L.numeroFactura(prefijo, n);
      escribirConfig("factura_siguiente:" + prefijo, n + 1);
      const r = q(`INSERT INTO facturas(numero, fecha, cliente, documento, direccion, correo, proyecto_id, subtotal, iva, total, estado, notas, usuario)
                   VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'emitida', ?, ?)`)
        .run(numero, Date.now(), d.cliente.trim(), d.documento || "", d.direccion || "", d.correo || "",
          d.proyectoId === undefined ? null : d.proyectoId, c.subtotal, c.iva, c.total, d.notas || "", usuario);
      const fid = Number(r.lastInsertRowid);
      d.items.forEach(it => {
        const pid = it.productoId === undefined ? null : it.productoId;
        q("INSERT INTO factura_items(factura_id, producto_id, descripcion, cantidad, precio, iva) VALUES(?, ?, ?, ?, ?, ?)")
          .run(fid, pid, it.descripcion.trim(), it.cantidad, it.precio, it.iva);
        const p = pid !== null && productos[pid];
        if (p && p.tipo === "producto") movimiento(p, "salida", it.cantidad, "Factura " + numero, usuario);
      });
      return fid;
    });
    return obtenerFactura(id);
  }
  function anularFactura(id, motivo, usuario) {
    const f = obtenerFactura(id);
    if (!f) return null;
    const e = [];
    if (f.estado === "anulada") e.push("La factura ya está anulada.");
    if (!String(motivo || "").trim()) e.push("Indica el motivo de la anulación.");
    if (e.length) throw invalido(e);
    transaccion(() => {
      q("UPDATE facturas SET estado = 'anulada', anulacion = ? WHERE id = ?").run(String(motivo).trim() + " (" + usuario + ")", id);
      // Devuelve al inventario las unidades que salieron con la factura.
      f.items.forEach(it => {
        const p = it.productoId !== null && obtenerProducto(it.productoId);
        if (p && p.tipo === "producto") movimiento(p, "entrada", it.cantidad, "Anulación " + f.numero, usuario);
      });
    });
    return obtenerFactura(id);
  }

  /* ---------- Datos iniciales ---------- */
  function sembrar() {
    if (q("SELECT COUNT(*) AS n FROM usuarios").get().n > 0) return false;
    const hash = opciones.hash, clave = opciones.claveDemo;
    if (!hash || !clave) throw new Error("Se requiere opciones.hash y opciones.claveDemo para crear los usuarios iniciales.");
    const ahora = Date.now(), D = L.DIA;
    transaccion(() => {
      [["admin", "Nestor Benítez", "administrador", null], ["gestor", "Laura G.", "gestor", null],
       ["desarrollador", "Andrés P.", "desarrollador", null], ["sonrisa", "Clínica Dental Sonrisa", "cliente", "Clínica Dental Sonrisa"]]
        .forEach(u => q("INSERT INTO usuarios(usuario, nombre, rol, clave, cliente, activo, creado) VALUES(?, ?, ?, ?, ?, 1, ?)")
          .run(u[0], u[1], u[2], hash(clave), u[3], ahora));
      [["Clínica Dental Sonrisa", "Sitio web + agenda en línea", "Medellín", "curso", "Laura G.", 3, 4800000, [["Anticipo 50%", 2400000, -20]]],
       ["Ferretería El Tornillo", "Tienda virtual", "Cali", "riesgo", "Andrés P.", 2, 6500000, [["Anticipo 30%", 1950000, -35]]],
       ["Colegio San Gabriel", "Portal institucional", "Bogotá", "curso", "Laura G.", 18, 9200000, [["Anticipo 40%", 3680000, -10]]],
       ["Café Origen", "Landing page", "Bucaramanga", "entregado", "Nestor", -4, 2100000, [["Anticipo 50%", 1050000, -30], ["Saldo", 1050000, -3]]],
       ["Taller Mecánico Rápido", "Sitio corporativo", "Barranquilla", "curso", "Andrés P.", 25, 3400000, [["Anticipo 50%", 1700000, -6]]],
       ["Spa Aurora", "Reservas en línea", "Medellín", "entregado", "Nestor", -1, 5200000, [["Anticipo 50%", 2600000, -28]]]]
        .forEach(x => insertarProyecto({ cli: x[0], pro: x[1], ciu: x[2], est: x[3], res: x[4], due: ahora + x[5] * D, tot: x[6],
          pag: x[7].map(y => [y[0], y[1], ahora + y[2] * D]), log: [["Proyecto creado", "—"]] }));
      [["PLT-001", "Licencia de plantilla premium", "producto", 250000, 19, 12, 3],
       ["PLG-002", "Licencia de plugin de reservas", "producto", 180000, 19, 4, 5],
       ["DOM-003", "Dominio .com.co prepagado (1 año)", "producto", 95000, 19, 10, 2],
       ["SSL-004", "Certificado SSL anual", "producto", 120000, 19, 2, 2],
       ["SRV-101", "Hosting anual", "servicio", 480000, 19, 0, 0],
       ["SRV-102", "Mantenimiento mensual del sitio", "servicio", 350000, 19, 0, 0],
       ["SRV-103", "Hora de soporte técnico", "servicio", 90000, 19, 0, 0]]
        .forEach(x => {
          const r = q("INSERT INTO productos(codigo, nombre, tipo, precio, iva, stock, stock_min, activo) VALUES(?, ?, ?, ?, ?, 0, ?, 1)")
            .run(x[0], x[1], x[2], x[3], x[4], x[6]);
          if (x[5] > 0) movimiento(obtenerProducto(Number(r.lastInsertRowid)), "entrada", x[5], "Inventario inicial", "admin");
        });
    });
    crearFactura({
      cliente: "Clínica Dental Sonrisa", documento: "NIT 900.123.456-7", direccion: "Medellín", correo: "",
      proyectoId: 1, notas: "Servicios complementarios del sitio web.",
      items: [{ productoId: 5, descripcion: "Hosting anual", cantidad: 1, precio: 480000, iva: 19 },
              { productoId: 3, descripcion: "Dominio .com.co prepagado (1 año)", cantidad: 1, precio: 95000, iva: 19 }]
    }, "admin");
    return true;
  }

  return {
    db, transaccion, sembrar,
    empresa, guardarEmpresa,
    usuarioPorNombre, usuarioPorId, listarUsuarios, crearUsuario, actualizarUsuario, cambiarClave, publico,
    crearSesion, usuarioPorSesion, cerrarSesion,
    obtenerProyecto, listarProyectos, crearProyecto, cambiarEstado, registrarPago,
    obtenerProducto, listarProductos, crearProducto, actualizarProducto, registrarMovimiento, listarMovimientos,
    listarFacturas, obtenerFactura, crearFactura, anularFactura,
    cerrar: () => db.close()
  };
}

module.exports = { crear, ESQUEMA, EMPRESA, DURACION_SESION };
