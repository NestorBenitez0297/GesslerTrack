/* Pruebas de integración: servidor HTTP + base de datos. Se ejecutan dos veces: con SQLite y con Postgres (PGlite).
 * Cubren login, permisos por rol, inventario, facturación, persistencia y el asistente (con la API de IA simulada).
 */
"use strict";
const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { crearApp } = require("../src/servidor/servidor.js");
const repositorio = require("../src/persistencia/repositorio.js");
const auth = require("../src/servidor/autenticacion.js");
const adaptadores = require("../src/persistencia/adaptadores.js");
const { PGlite } = require("@electric-sql/pglite");

const CLAVE = "Prueba2026";
let ultimaPeticionIA = null;

/* Respuesta simulada del proveedor de IA (no se usa internet en las pruebas). */
async function fetchFalso(url, op) {
  ultimaPeticionIA = { url, cuerpo: JSON.parse(op.body), auth: op.headers.Authorization };
  return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: "Respuesta simulada" } }] }) };
}

function suite(motor, nuevoAdaptador) {
describe(motor, () => {
  let app, base;
  const pedir = (m, r, o) => pedirA(base, m, r, o);
  before(async () => {
    app = crearApp({ adaptador: nuevoAdaptador(), env: { CLAVE_INICIAL: CLAVE, CHAT_PROVEEDOR: "groq", CHAT_API_KEY: "clave-falsa" }, fetchChat: fetchFalso });
    await new Promise(r => app.servidor.listen(0, "127.0.0.1", r));
    base = "http://127.0.0.1:" + app.servidor.address().port;
  });
  after(async () => { app.servidor.close(); await app.repo.cerrar(); });

  async function pedirA(base, metodo, ruta, { cuerpo, cookie, tipo } = {}) {
    const headers = {};
    if (cookie) headers.Cookie = cookie;
    if (cuerpo !== undefined) headers["Content-Type"] = tipo || "application/json";
    const r = await fetch(base + ruta, { method: metodo, headers, body: cuerpo === undefined ? undefined : (typeof cuerpo === "string" ? cuerpo : JSON.stringify(cuerpo)) });
    const texto = await r.text();
    let datos; try { datos = JSON.parse(texto); } catch (e) { datos = texto; }
    return { estado: r.status, datos, cookie: (r.headers.get("set-cookie") || "").split(";")[0] };
  }
  async function entrar(usuario, clave = CLAVE) {
    const r = await pedir("POST", "/api/login", { cuerpo: { usuario, clave } });
    assert.equal(r.estado, 200, JSON.stringify(r.datos));
    return r.cookie;
  }

  test("CP-34 · Login: credenciales correctas abren sesión con cookie HttpOnly; incorrectas se rechazan", async () => {
    const r = await pedir("POST", "/api/login", { cuerpo: { usuario: "admin", clave: CLAVE } });
    assert.equal(r.estado, 200);
    assert.equal(r.datos.rol, "administrador");
    assert.ok(!("clave" in r.datos), "no debe exponer el hash");
    const malo = await pedir("POST", "/api/login", { cuerpo: { usuario: "admin", clave: "incorrecta1" } });
    assert.equal(malo.estado, 401);
    assert.equal(malo.datos.error, "Usuario o contraseña incorrectos.");
    const inexistente = await pedir("POST", "/api/login", { cuerpo: { usuario: "nadie", clave: "x" } });
    assert.equal(inexistente.datos.error, malo.datos.error, "el mensaje no revela si el usuario existe");
    const s = await pedir("GET", "/api/sesion", { cookie: r.cookie });
    assert.equal(s.datos.usuario, "admin");
    await pedir("POST", "/api/logout", { cuerpo: {}, cookie: r.cookie });
    assert.equal((await pedir("GET", "/api/sesion", { cookie: r.cookie })).estado, 401);
  });

  test("CP-35 · Sin sesión no se accede a la API", async () => {
    for (const ruta of ["/api/proyectos", "/api/productos", "/api/facturas", "/api/usuarios"])
      assert.equal((await pedir("GET", ruta)).estado, 401, ruta);
  });

  test("CP-36 · Bloqueo tras 5 intentos fallidos (guardado en la base, vale para todas las instancias)", async () => {
    const ip = "10.9.8.7";
    for (let i = 0; i < repositorio.MAX_FALLOS; i++) await app.repo.registrarFallo(ip, 1000);
    assert.equal(await app.repo.accesoBloqueado(ip, 1001), true);
    assert.equal(await app.repo.accesoBloqueado(ip, 1000 + repositorio.BLOQUEO_MS + 1), false);
    await app.repo.limpiarFallos(ip);
  });

  test("CP-37 · Permisos por rol aplicados en el servidor", async () => {
    const cli = await entrar("sonrisa"), dev = await entrar("desarrollador"), ges = await entrar("gestor");
    // Cliente: solo sus proyectos y facturas; no puede crear productos ni ver el tablero.
    const pc = await pedir("GET", "/api/proyectos", { cookie: cli });
    assert.deepEqual([...new Set(pc.datos.map(p => p.cli))], ["Clínica Dental Sonrisa"]);
    assert.deepEqual(pc.datos[0].log, [], "la bitácora interna no se muestra al cliente");
    assert.equal((await pedir("POST", "/api/productos", { cookie: cli, cuerpo: {} })).estado, 403);
    assert.equal((await pedir("GET", "/api/productos", { cookie: cli })).estado, 403);
    // Desarrollador: ve proyectos sin montos, no ve facturas.
    const pd = await pedir("GET", "/api/proyectos", { cookie: dev });
    assert.ok(pd.datos.every(p => p.tot === 0 && p.pag.length === 0));
    assert.equal((await pedir("GET", "/api/facturas", { cookie: dev })).estado, 403);
    // Gestor: no gestiona usuarios.
    assert.equal((await pedir("GET", "/api/usuarios", { cookie: ges })).estado, 403);
  });

  test("CP-38 · Inventario: alta de producto, movimientos y trazabilidad", async () => {
    const ges = await entrar("gestor");
    const r = await pedir("POST", "/api/productos", { cookie: ges, cuerpo: { codigo: "cab-01", nombre: "Cable HDMI", tipo: "producto", precio: 25000, iva: 19, stock: 10, stockMin: 2 } });
    assert.equal(r.estado, 200, JSON.stringify(r.datos));
    assert.equal(r.datos.codigo, "CAB-01");
    const id = r.datos.id;
    const dup = await pedir("POST", "/api/productos", { cookie: ges, cuerpo: { codigo: "CAB-01", nombre: "Otro", tipo: "producto", precio: 1, iva: 0, stock: 0, stockMin: 0 } });
    assert.deepEqual(dup.datos.errores, ["Ya existe un producto con ese código."]);
    assert.equal((await pedir("POST", `/api/productos/${id}/movimientos`, { cookie: ges, cuerpo: { tipo: "salida", cantidad: 3, motivo: "Venta mostrador" } })).datos.stock, 7);
    const exceso = await pedir("POST", `/api/productos/${id}/movimientos`, { cookie: ges, cuerpo: { tipo: "salida", cantidad: 50 } });
    assert.equal(exceso.estado, 400);
    assert.equal((await pedir("POST", `/api/productos/${id}/movimientos`, { cookie: ges, cuerpo: { tipo: "ajuste", cantidad: 9, motivo: "Conteo" } })).datos.stock, 9);
    const movs = (await pedir("GET", `/api/productos/${id}/movimientos`, { cookie: ges })).datos;
    assert.deepEqual(movs.map(m => [m.tipo, m.cantidad, m.stockFinal]), [["ajuste", 9, 9], ["salida", 3, 7], ["entrada", 10, 10]]);
  });

  test("CP-39 · Factura: numeración consecutiva, descuento de stock y anulación que lo devuelve", async () => {
    const ges = await entrar("gestor");
    const antes = (await pedir("GET", "/api/productos", { cookie: ges })).datos.find(p => p.codigo === "PLT-001");
    const r = await pedir("POST", "/api/facturas", { cookie: ges, cuerpo: {
      cliente: "Café Origen", documento: "CC 123", items: [
        { productoId: antes.id, descripcion: "Plantilla", cantidad: 2, precio: 250000, iva: 19 },
        { productoId: null, descripcion: "Ajustes de diseño", cantidad: 1, precio: 100000, iva: 0 }] } });
    assert.equal(r.estado, 200, JSON.stringify(r.datos));
    assert.equal(r.datos.numero, "FV-000002"); // la FV-000001 es la de demostración
    assert.deepEqual([r.datos.subtotal, r.datos.iva, r.datos.total], [600000, 95000, 695000]);
    const tras = (await pedir("GET", "/api/productos", { cookie: ges })).datos.find(p => p.id === antes.id);
    assert.equal(tras.stock, antes.stock - 2);
    const sinStock = await pedir("POST", "/api/facturas", { cookie: ges, cuerpo: { cliente: "X", items: [{ productoId: antes.id, descripcion: "P", cantidad: 999, precio: 1, iva: 19 }] } });
    assert.equal(sinStock.estado, 400);
    assert.match(sinStock.datos.errores[0], /Stock insuficiente/);
    const an = await pedir("POST", `/api/facturas/${r.datos.id}/anular`, { cookie: ges, cuerpo: { motivo: "Error en datos" } });
    assert.equal(an.datos.estado, "anulada");
    assert.equal((await pedir("GET", "/api/productos", { cookie: ges })).datos.find(p => p.id === antes.id).stock, antes.stock);
    assert.equal((await pedir("POST", `/api/facturas/${r.datos.id}/anular`, { cookie: ges, cuerpo: { motivo: "otra vez" } })).estado, 400);
  });

  test("CP-40 · El cliente solo puede abrir sus propias facturas", async () => {
    const ges = await entrar("gestor"), cli = await entrar("sonrisa");
    const ajena = await pedir("POST", "/api/facturas", { cookie: ges, cuerpo: { cliente: "Spa Aurora", items: [{ descripcion: "Hora soporte", cantidad: 1, precio: 90000, iva: 19 }] } });
    assert.equal((await pedir("GET", `/api/facturas/${ajena.datos.id}`, { cookie: cli })).estado, 404);
    const propias = (await pedir("GET", "/api/facturas", { cookie: cli })).datos;
    assert.ok(propias.length >= 1 && propias.every(f => f.cliente === "Clínica Dental Sonrisa"));
    assert.equal((await pedir("GET", `/api/facturas/${propias[0].id}`, { cookie: cli })).estado, 200);
  });

  test("CP-41 · Gestión de usuarios: crear, iniciar sesión y desactivar", async () => {
    const adm = await entrar("admin");
    const debil = await pedir("POST", "/api/usuarios", { cookie: adm, cuerpo: { usuario: "nuevo", nombre: "Nuevo", rol: "gestor", clave: "corta" } });
    assert.equal(debil.estado, 400);
    const r = await pedir("POST", "/api/usuarios", { cookie: adm, cuerpo: { usuario: "maria", nombre: "María R.", rol: "gestor", clave: "Maria2026x" } });
    assert.equal(r.estado, 200, JSON.stringify(r.datos));
    const sm = await entrar("maria", "Maria2026x");
    await pedir("PUT", `/api/usuarios/${r.datos.id}`, { cookie: adm, cuerpo: { nombre: "María R.", rol: "gestor", activo: false } });
    assert.equal((await pedir("GET", "/api/sesion", { cookie: sm })).estado, 401, "la sesión del usuario desactivado se cierra");
    const ultimo = await pedir("PUT", "/api/usuarios/1", { cookie: adm, cuerpo: { nombre: "Admin", rol: "gestor", activo: true } });
    assert.deepEqual(ultimo.datos.errores, ["Debe quedar al menos un administrador activo."]);
  });

  test("CP-42 · Cambio de contraseña", async () => {
    const adm = await entrar("admin");
    await pedir("POST", "/api/usuarios", { cookie: adm, cuerpo: { usuario: "pedro", nombre: "Pedro", rol: "desarrollador", clave: "Pedro2026x" } });
    const c = await entrar("pedro", "Pedro2026x");
    assert.equal((await pedir("POST", "/api/clave", { cookie: c, cuerpo: { actual: "mala", nueva: "Nueva2026x" } })).estado, 400);
    assert.equal((await pedir("POST", "/api/clave", { cookie: c, cuerpo: { actual: "Pedro2026x", nueva: "Nueva2026x" } })).estado, 200);
    await entrar("pedro", "Nueva2026x");
  });

  test("CP-43 · Asistente IA: envía solo los datos permitidos al rol y no expone la clave", async () => {
    const cli = await entrar("sonrisa");
    const r = await pedir("POST", "/api/chat", { cookie: cli, cuerpo: { mensajes: [{ rol: "usuario", texto: "¿Cuánto debo?" }] } });
    assert.equal(r.estado, 200);
    assert.equal(r.datos.texto, "Respuesta simulada");
    const sistema = ultimaPeticionIA.cuerpo.messages[0].content;
    assert.match(sistema, /Clínica Dental Sonrisa/);
    assert.doesNotMatch(sistema, /Ferretería El Tornillo/, "no incluye proyectos de otros clientes");
    assert.doesNotMatch(sistema, /INVENTARIO/, "el cliente no ve inventario");
    assert.equal(ultimaPeticionIA.auth, "Bearer clave-falsa");
    assert.ok(!JSON.stringify(await pedir("GET", "/api/chat/estado", { cookie: cli })).includes("clave-falsa"));
    assert.equal((await pedir("POST", "/api/chat", { cookie: cli, cuerpo: { mensajes: [] } })).estado, 400);
  });

  test("CP-44 · Asistente sin clave configurada responde con instrucciones", async () => {
    const chatbot = require("../src/servidor/chatbot.js");
    const r = await chatbot.responder({ cfg: chatbot.configuracion({}), repo: app.repo, usuario: { rol: "gestor", nombre: "X" }, mensajes: [{ rol: "usuario", texto: "hola" }], fetchFn: fetchFalso });
    assert.equal(r.estado, 503);
    assert.match(r.error, /CHAT_API_KEY/);
  });

  test("CP-45 · Seguridad HTTP: CSRF, archivos internos y cabeceras", async () => {
    const ges = await entrar("gestor");
    const form = await pedir("POST", "/api/productos", { cookie: ges, cuerpo: "codigo=X", tipo: "application/x-www-form-urlencoded" });
    assert.equal(form.estado, 415);
    for (const ruta of ["/src/servidor/servidor.js", "/src/persistencia/repositorio.js", "/package.json", "/.env", "/%2e%2e/%2e%2e/Windows/win.ini", "/datos/gessler.db"])
      assert.equal((await pedir("GET", ruta)).estado, 404, ruta);
    const r = await fetch(base + "/");
    assert.equal(r.status, 200);
    assert.match(r.headers.get("content-security-policy"), /default-src 'self'/);
    assert.equal((await fetch(base + "/src/logica/reglas.js")).status, 200);
  });

});
}
suite("SQLite", () => adaptadores.sqlite(":memory:"));
suite("Postgres (PGlite)", () => adaptadores.pglite(new PGlite()));

test("CP-21 · Persistencia: los datos se conservan al reiniciar el servidor", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gt-")), ruta = path.join(dir, "prueba.db");
  const op = { hash: auth.hashClave, claveDemo: CLAVE };
  let r = repositorio.crear({ sqlite: ruta }, op);
  assert.equal(await r.iniciar(), true);
  const p = await r.crearProyecto({ cliente: "Nuevo SAS", total: 1000000, anticipo: 0 });
  await r.cerrar();
  r = repositorio.crear({ sqlite: ruta }, op);
  assert.equal(await r.iniciar(), false, "no vuelve a sembrar datos");
  assert.equal((await r.obtenerProyecto(p.id)).cli, "Nuevo SAS");
  await r.cerrar();
  fs.rmSync(dir, { recursive: true, force: true });
});

for (const [motor, nuevo] of [["SQLite", () => adaptadores.sqlite(":memory:")], ["Postgres (PGlite)", () => adaptadores.pglite(new PGlite())]])
test("CP-22 · Persistencia (" + motor + "): una operación con error no deja cambios a medias (transacción)", async () => {
  const r = repositorio.crear({ adaptador: nuevo() }, { hash: auth.hashClave, claveDemo: CLAVE });
  await r.iniciar();
  const facturas = (await r.listarFacturas()).length, stock = (await r.obtenerProducto(1)).stock;
  await assert.rejects(() => r.crearFactura({ cliente: "X", items: [{ productoId: 1, descripcion: "A", cantidad: 1, precio: 1, iva: 19 }, { productoId: 99, descripcion: "B", cantidad: 1, precio: 1, iva: 19 }] }, "t"));
  assert.equal((await r.listarFacturas()).length, facturas);
  assert.equal((await r.obtenerProducto(1)).stock, stock);
  await r.cerrar();
});
