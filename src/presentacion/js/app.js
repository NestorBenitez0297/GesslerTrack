/* Capa de presentación — Gessler Track
 * Dibuja la interfaz y delega reglas en GT.logica y datos en el servidor (GT.api).
 * Los permisos solo ocultan opciones; quien decide es el servidor en cada petición.
 */
(function () {
"use strict";
const L = GT.logica, api = GT.api;
const { ESTADOS: EST, cop } = L, esc = L.escapar;
const $ = s => document.querySelector(s), $$ = s => Array.from(document.querySelectorAll(s));
const fd = t => (typeof t === "number" ? new Date(t).toLocaleDateString("es-CO", { day: "2-digit", month: "short" }) : esc(t));
const fl = t => new Date(t).toLocaleDateString("es-CO", { day: "2-digit", month: "short", year: "numeric" });
const fh = t => new Date(t).toLocaleString("es-CO", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
const avisos = e => (e && e.length ? `<div class="err" role="alert">${e.map(m => `<div>${esc(m)}</div>`).join("")}</div>` : "");
const val = s => { const el = $(s); return el ? el.value : ""; };
const num = s => { const v = val(s).trim(); return v === "" ? NaN : Number(v); };
const opts = (obj, sel) => Object.keys(obj).map(k => `<option value="${esc(k)}" ${k === String(sel) ? "selected" : ""}>${esc(obj[k])}</option>`).join("");
const clientes = () => Array.from(new Set(S.proyectos.map(p => p.cli))).sort();

const VISTAS = [
  ["proyectos", "Proyectos", "ver_equipo"], ["mis", "Mis proyectos", "ver_cliente"], ["inventario", "Inventario", "ver_inventario"],
  ["facturas", "Facturas", "ver_facturas"], ["usuarios", "Usuarios", "gestionar_usuarios"], ["empresa", "Empresa", "configurar_empresa"]
];
const NOMBRE_PERMISO = {
  ver_equipo: "ver tablero de proyectos", crear_proyecto: "crear proyectos", cambiar_estado: "cambiar estados",
  registrar_pago: "registrar pagos", ver_pagos: "ver pagos", ver_inventario: "ver inventario",
  gestionar_inventario: "gestionar inventario", ver_facturas: "ver facturas", emitir_factura: "emitir facturas",
  anular_factura: "anular facturas", usar_chat: "usar el asistente", gestionar_usuarios: "gestionar usuarios",
  configurar_empresa: "configurar la empresa", ver_cliente: "ver sus proyectos"
};

function estadoInicial() {
  return {
    u: null, vista: "", cuenta: false, proyectos: [], productos: [], facturas: [], usuarios: [], empresa: {},
    p: { fc: "", fe: "", fp: "", sel: null, adding: false },
    i: { q: "", tipo: "", bajos: false, editar: null, mov: null, movs: [] },
    f: { q: "", nueva: false, cab: {}, items: [] },
    us: { editar: null },
    chat: { abierto: false, mensajes: [], cargando: false, estado: null }
  };
}
let S = estadoInicial();
const ok = a => !!S.u && L.puede(S.u.rol, a);

/* ---------- Utilidades de interfaz ---------- */
let tToast;
function toast(msg, error) {
  const t = $("#toast");
  t.textContent = msg; t.className = "toast " + (error ? "mal" : "bien"); t.hidden = false;
  clearTimeout(tToast); tToast = setTimeout(() => { t.hidden = true; }, 4000);
}
/* Ejecuta una llamada a la API; muestra los errores en la caja indicada o en un aviso flotante. */
async function intentar(fn, caja) {
  try { return await fn(); } catch (e) {
    if (e.estado === 401 && S.u) { salirLocal(); toast(e.message, true); return undefined; }
    if (caja && $(caja)) $(caja).innerHTML = avisos(e.errores); else toast(e.message, true);
    return undefined;
  }
}
function errorLocal(caja, errores) { $(caja).innerHTML = avisos(errores); $(caja).scrollIntoView({ behavior: "smooth", block: "center" }); }

async function cargar() {
  const t = [api.get("/api/empresa").then(r => { S.empresa = r; })];
  if (ok("ver_equipo") || ok("ver_cliente")) t.push(api.get("/api/proyectos").then(r => { S.proyectos = r; }));
  if (ok("ver_inventario") || ok("emitir_factura")) t.push(api.get("/api/productos").then(r => { S.productos = r; }));
  if (ok("ver_facturas")) t.push(api.get("/api/facturas").then(r => { S.facturas = r; }));
  if (ok("gestionar_usuarios")) t.push(api.get("/api/usuarios").then(r => { S.usuarios = r; }));
  await Promise.all(t);
}
async function recargar() { await intentar(cargar); render(); }

/* ---------- Sesión ---------- */
function vLogin() {
  return `<section class="panel login"><h2>Iniciar sesión</h2>
<p class="note">Ingresa con el usuario y la contraseña que te asignó el administrador.</p><div id="lErr"></div>
<form id="fLogin" class="grid"><label>Usuario<input id="lU" autocomplete="username" required></label>
<label>Contraseña<input id="lC" type="password" autocomplete="current-password" required></label>
<button class="btn" type="submit" id="lBtn">Ingresar</button></form></section>`;
}
async function entrar(u) { S = estadoInicial(); S.u = u; await intentar(cargar); render(); }
function salirLocal() { S = estadoInicial(); $("#chat").dataset.listo = ""; render(); }
async function salir() { await intentar(() => api.post("/api/logout")); salirLocal(); }

function vCuenta() {
  return `<section class="panel" id="panCuenta"><h2>Mi cuenta · ${esc(S.u.usuario)}</h2><div id="cErr"></div>
<div class="g3"><label>Contraseña actual<input id="cAct" type="password" autocomplete="current-password"></label>
<label>Nueva contraseña<input id="cNue" type="password" autocomplete="new-password"></label>
<label>Confirmar nueva contraseña<input id="cCon" type="password" autocomplete="new-password"></label></div>
<p class="note">Mínimo 8 caracteres, con letras y números. Se cerrarán tus sesiones en otros equipos.</p>
<div><button class="btn" id="cGuardar">Cambiar contraseña</button> <button class="btn sec" id="cCerrar">Cerrar</button></div></section>`;
}

/* ---------- Proyectos (equipo) ---------- */
function fila(p) {
  const now = Date.now(), pc = L.porcentajePagado(p), d = L.diasRestantes(p, now), due = L.proximoAVencer(p, now);
  return `<div class="row ${due ? "due" : ""}" data-id="${p.id}" tabindex="0"><div><h3>${esc(p.cli)}</h3><small>${esc(p.pro)}</small></div>
<div><span class="badge b-${p.est}">${EST[p.est]}</span><br><small>${esc(p.ciu)}</small></div>
<div><small>Entrega</small><br><b>${fd(p.due)}</b>${due ? ` <span class="badge b-riesgo">${d < 0 ? "vencido" : d + " d"}</span>` : ""}</div>
<div>${ok("ver_pagos") ? `<small>Pagado ${cop(L.pagado(p))} de ${cop(p.tot)}</small><div class="prog"><i style="width:${pc}%"></i></div>` : `<small>Responsable</small><br><b>${esc(p.res)}</b>`}</div></div>`;
}
function vProyectos() {
  const f = S.p, P = S.proyectos, k = L.indicadores(P, Date.now());
  const list = L.filtrar(P, { ciudad: f.fc, estado: f.fe, pago: f.fp }), ciu = Array.from(new Set(P.map(p => p.ciu))).sort();
  const sel = f.sel && P.find(p => p.id === f.sel);
  return `<section class="kpis"><div class="kpi"><span>Proyectos activos</span><b>${k.activos}</b></div>
${ok("ver_pagos") ? `<div class="kpi al"><span>Pagos pendientes</span><b>${cop(k.pendiente)}</b></div>` : ""}
<div class="kpi al"><span>Próximos a vencer (≤${L.DIAS_ALERTA} días)</span><b>${k.porVencer}</b></div></section>
<div class="bar"><select id="fc" aria-label="Ciudad"><option value="">Todas las ciudades</option>${ciu.map(c => `<option value="${esc(c)}" ${c === f.fc ? "selected" : ""}>${esc(c)}</option>`).join("")}</select>
<select id="fe" aria-label="Estado"><option value="">Todos los estados</option>${opts(EST, f.fe)}</select>
${ok("ver_pagos") ? `<select id="fp" aria-label="Pago"><option value="">Todos los pagos</option><option value="pend" ${f.fp === "pend" ? "selected" : ""}>Con saldo pendiente</option><option value="ok" ${f.fp === "ok" ? "selected" : ""}>Pagados al 100%</option></select>` : ""}
<span class="sp"></span>${ok("crear_proyecto") ? `<button class="btn" id="add">+ Nuevo proyecto</button>` : ""}</div>
${f.adding && ok("crear_proyecto") ? formProyecto() : ""}${sel ? detalle(sel) : ""}
<div class="list">${list.map(fila).join("") || '<p class="note">Sin resultados para este filtro.</p>'}</div>`;
}
function detalle(p) {
  return `<section class="panel" id="det"><h2>${esc(p.cli)} · ${esc(p.pro)}</h2>
<p class="note">Responsable: ${esc(p.res)} · Ciudad: ${esc(p.ciu)} · Entrega: ${fl(p.due)}</p>
${ok("cambiar_estado") ? `<div id="eErr"></div><div class="g2"><label>Estado<select id="se">${opts(EST, p.est)}</select></label>
<label>Comentario del cambio<input id="sc" placeholder="Ej.: cliente aprobó diseño" maxlength="200"></label></div>
<div><button class="btn" id="sg">Guardar cambio</button></div>` : ""}
${ok("registrar_pago") ? `<div id="pgErr"></div><div class="g2"><label>Registrar pago (COP)<input id="pm" type="number" min="1" step="1" placeholder="Monto"></label><label>Concepto<input id="pc" placeholder="Ej.: Abono 2" maxlength="80"></label></div>
<div><button class="btn" id="pg">Registrar pago</button>${ok("emitir_factura") ? ` <button class="btn sec" id="facturarP">Facturar a este cliente</button>` : ""}</div>` : ""}
${ok("ver_pagos") ? `<h3>Historial de pagos</h3>${hist(p)}` : ""}<h3>Bitácora de cambios</h3>
<table>${p.log.map(l => `<tr><td>${esc(l[0])}</td><td>${fd(l[1])}</td></tr>`).join("")}</table>
<div><button class="btn sec" id="cl">Cerrar</button></div></section>`;
}
function hist(p) {
  return `<table><tr><th>Fecha</th><th>Concepto</th><th class="n">Monto</th></tr>${p.pag.map(x => `<tr><td>${fd(x[2])}</td><td>${esc(x[0])}</td><td class="n">${cop(x[1])}</td></tr>`).join("")}
<tr><th></th><th>Saldo pendiente</th><th class="n">${cop(L.saldo(p))}</th></tr></table>`;
}
function formProyecto() {
  return `<section class="panel" id="frm"><h2>Nuevo proyecto</h2><div id="nErr"></div><b>1. Cliente</b>
<div class="g2"><label>Nombre del cliente *<input id="nc" list="dlCli" maxlength="200"></label><label>Ciudad<input id="nu" maxlength="80"></label></div>
<datalist id="dlCli">${clientes().map(c => `<option value="${esc(c)}">`).join("")}</datalist>
<b>2. Proyecto</b><div class="g2"><label>Descripción<input id="np" maxlength="200"></label><label>Fecha de entrega<input id="nf" type="date"></label>
<label>Responsable<input id="nr" maxlength="80"></label></div>
<b>3. Condiciones de pago</b><div class="g2"><label>Valor total (COP) *<input id="nt" type="number" min="1" step="1"></label><label>Anticipo (COP)<input id="na" type="number" min="0" step="1"></label></div>
<div><button class="btn" id="ns">Crear proyecto</button> <button class="btn sec" id="nx">Cancelar</button></div></section>`;
}

/* ---------- Mis proyectos (cliente) ---------- */
function vMis() {
  return `<section class="panel"><h2>Hola, ${esc(S.u.cliente || S.u.nombre)}</h2>
<p class="note">Aquí ves el estado de tus proyectos y tus pagos. Tus facturas están en la pestaña Facturas.</p></section>
${S.proyectos.map(p => `<section class="panel"><h2>${esc(p.pro)}</h2>
<div class="kpis"><div class="kpi"><span>Estado</span><b class="m">${EST[p.est]}</b></div><div class="kpi"><span>Entrega estimada</span><b class="m">${fl(p.due)}</b></div>
<div class="kpi"><span>Pagado</span><b class="m">${L.porcentajePagado(p)} %</b></div></div><h3>Historial de pagos</h3>${hist(p)}</section>`).join("")
  || '<p class="note">No tienes proyectos registrados.</p>'}`;
}

/* ---------- Inventario ---------- */
function productosFiltrados() {
  const q = S.i.q.trim().toLowerCase();
  return S.productos.filter(p => (!q || p.codigo.toLowerCase().includes(q) || p.nombre.toLowerCase().includes(q)) &&
    (!S.i.tipo || p.tipo === S.i.tipo) && (!S.i.bajos || L.stockBajo(p)));
}
function listaProductos() {
  const P = productosFiltrados(), g = ok("gestionar_inventario");
  if (!P.length) return '<p class="note">Sin resultados.</p>';
  return `<div class="tabla"><table><tr><th>Código</th><th>Nombre</th><th>Tipo</th><th class="n">Precio sin IVA</th><th>IVA</th><th class="n">Stock</th><th></th></tr>
${P.map(p => `<tr class="${p.activo ? "" : "inactivo"}"><td><b>${esc(p.codigo)}</b></td><td>${esc(p.nombre)}${p.activo ? "" : ' <span class="badge b-pagado">Inactivo</span>'}</td>
<td>${L.TIPOS_PRODUCTO[p.tipo]}</td><td class="n">${cop(p.precio)}</td><td>${p.iva} %</td>
<td class="n">${p.tipo === "producto" ? `<b>${p.stock}</b>${L.stockBajo(p) ? ' <span class="badge b-riesgo">bajo</span>' : ""}<br><small>mín. ${p.stockMin}</small>` : "—"}</td>
<td class="acc">${p.tipo === "producto" ? `<button class="btn sec" data-mov="${p.id}">${g ? "Movimientos" : "Historial"}</button>` : ""}${g ? ` <button class="btn sec" data-edit="${p.id}">Editar</button>` : ""}</td></tr>`).join("")}</table></div>`;
}
function vInventario() {
  const k = L.indicadoresInventario(S.productos);
  return `<section class="kpis"><div class="kpi"><span>Ítems activos</span><b>${k.productos}</b></div>
<div class="kpi"><span>Unidades en stock</span><b>${k.unidades}</b></div><div class="kpi"><span>Valor del inventario</span><b>${cop(k.valor)}</b></div>
<div class="kpi ${k.bajos ? "al" : ""}"><span>Con stock bajo</span><b>${k.bajos}</b></div></section>
<div class="bar"><input id="iq" type="search" placeholder="Buscar por código o nombre" value="${esc(S.i.q)}" aria-label="Buscar">
<select id="itp" aria-label="Tipo"><option value="">Todos los tipos</option>${opts(L.TIPOS_PRODUCTO, S.i.tipo)}</select>
<label class="chk"><input type="checkbox" id="ib" ${S.i.bajos ? "checked" : ""}> Solo stock bajo</label>
<span class="sp"></span>${ok("gestionar_inventario") ? '<button class="btn" id="iNuevo">+ Nuevo producto o servicio</button>' : ""}</div>
${S.i.editar ? formProducto() : ""}${S.i.mov ? panelMovimientos() : ""}<div id="iLista">${listaProductos()}</div>`;
}
function formProducto() {
  const nuevo = S.i.editar === "nuevo";
  const p = nuevo ? { codigo: "", nombre: "", tipo: "producto", precio: "", iva: 19, stockMin: 0, activo: true } : S.productos.find(x => x.id === S.i.editar);
  if (!p) return "";
  const hp = p.tipo === "producto" ? "" : "hid";
  return `<section class="panel" id="frmP"><h2>${nuevo ? "Nuevo producto o servicio" : "Editar " + esc(p.codigo)}</h2><div id="prErr"></div>
<div class="g2"><label>Código *<input id="pCod" value="${esc(p.codigo)}" maxlength="30"></label><label>Nombre *<input id="pNom" value="${esc(p.nombre)}" maxlength="200"></label>
<label>Tipo<select id="pTipo" ${nuevo ? "" : "disabled"}>${opts(L.TIPOS_PRODUCTO, p.tipo)}</select></label>
<label>Precio unitario sin IVA (COP) *<input id="pPre" type="number" min="0" step="1" value="${esc(p.precio)}"></label>
<label>IVA<select id="pIva">${L.TASAS_IVA.map(t => `<option value="${t}" ${t === p.iva ? "selected" : ""}>${t} %</option>`).join("")}</select></label>
${nuevo ? `<label class="solo-prod ${hp}">Stock inicial<input id="pSto" type="number" min="0" step="1" value="0"></label>` : ""}
<label class="solo-prod ${hp}">Stock mínimo (alerta)<input id="pMin" type="number" min="0" step="1" value="${p.stockMin}"></label>
${nuevo ? "" : `<label class="chk"><input type="checkbox" id="pAct" ${p.activo ? "checked" : ""}> Activo (disponible para facturar)</label>`}</div>
${nuevo ? "" : '<p class="note">El stock se modifica con movimientos de entrada, salida o ajuste, para que quede trazabilidad.</p>'}
<div><button class="btn" id="pGuardar">Guardar</button> <button class="btn sec" id="pCancel">Cancelar</button></div></section>`;
}
function panelMovimientos() {
  const p = S.productos.find(x => x.id === S.i.mov);
  if (!p) return "";
  const tabla = S.i.movs.length ? `<div class="tabla"><table><tr><th>Fecha</th><th>Tipo</th><th class="n">Cantidad</th><th class="n">Stock final</th><th>Motivo</th><th>Usuario</th></tr>
${S.i.movs.map(m => `<tr><td>${fh(m.fecha)}</td><td>${L.TIPOS_MOVIMIENTO[m.tipo]}</td><td class="n">${m.tipo === "salida" ? "−" : m.tipo === "entrada" ? "+" : "="}${m.cantidad}</td>
<td class="n">${m.stockFinal}</td><td>${esc(m.motivo)}</td><td>${esc(m.usuario)}</td></tr>`).join("")}</table></div>` : '<p class="note">Sin movimientos registrados.</p>';
  return `<section class="panel" id="panM"><h2>${esc(p.codigo)} · ${esc(p.nombre)} — stock actual: ${p.stock}</h2>
${ok("gestionar_inventario") ? `<div id="mErr"></div><div class="g3"><label>Tipo de movimiento<select id="mTipo">${opts(L.TIPOS_MOVIMIENTO, "entrada")}</select></label>
<label><span id="mLbl">Cantidad</span><input id="mCant" type="number" min="0" step="1"></label><label>Motivo<input id="mMot" placeholder="Ej.: compra a proveedor" maxlength="200"></label></div>
<div><button class="btn" id="mReg">Registrar movimiento</button> <button class="btn sec" id="mCerrar">Cerrar</button></div>` : '<div><button class="btn sec" id="mCerrar">Cerrar</button></div>'}
<h3>Historial de movimientos</h3>${tabla}</section>`;
}

/* ---------- Facturas ---------- */
function tablaFacturas(F) {
  if (!F.length) return '<p class="note">No hay facturas para mostrar.</p>';
  return `<div class="tabla"><table><tr><th>Número</th><th>Fecha</th><th>Cliente</th><th class="n">Total</th><th>Estado</th><th></th></tr>
${F.map(f => `<tr><td><b>${esc(f.numero)}</b></td><td>${fl(f.fecha)}</td><td>${esc(f.cliente)}</td><td class="n">${cop(f.total)}</td>
<td><span class="badge ${f.estado === "emitida" ? "b-entregado" : "b-riesgo"}">${f.estado === "emitida" ? "Emitida" : "Anulada"}</span></td>
<td class="acc"><a class="btn sec" href="factura.html?id=${f.id}" target="_blank" rel="noopener">Ver / imprimir</a>${ok("anular_factura") && f.estado === "emitida" ? ` <button class="btn sec peligro" data-anular="${f.id}">Anular</button>` : ""}</td></tr>`).join("")}</table></div>`;
}
function facturasFiltradas() {
  const q = S.f.q.trim().toLowerCase();
  return S.facturas.filter(f => !q || f.numero.toLowerCase().includes(q) || f.cliente.toLowerCase().includes(q));
}
function vFacturas() {
  const emitidas = S.facturas.filter(f => f.estado === "emitida"), ini = new Date(); ini.setDate(1); ini.setHours(0, 0, 0, 0);
  const suma = l => l.reduce((a, f) => a + f.total, 0);
  return `${ok("emitir_factura") ? `<section class="kpis"><div class="kpi"><span>Facturas emitidas</span><b>${emitidas.length}</b></div>
<div class="kpi"><span>Total facturado</span><b>${cop(suma(emitidas))}</b></div>
<div class="kpi"><span>Facturado este mes</span><b>${cop(suma(emitidas.filter(f => f.fecha >= ini.getTime())))}</b></div></section>` : ""}
<div class="bar"><input id="fq" type="search" placeholder="Buscar por número o cliente" value="${esc(S.f.q)}" aria-label="Buscar factura">
<span class="sp"></span>${ok("emitir_factura") && !S.f.nueva ? '<button class="btn" id="fNueva">+ Nueva factura</button>' : ""}</div>
${S.f.nueva && ok("emitir_factura") ? formFactura() : ""}<div id="fLista">${tablaFacturas(facturasFiltradas())}</div>`;
}
const itemVacio = () => ({ productoId: null, descripcion: "", cantidad: 1, precio: 0, iva: 19 });
function nuevaFactura(cab, items) {
  S.f.nueva = true;
  S.f.cab = Object.assign({ cliente: "", documento: "", direccion: "", correo: "", proyectoId: "", notas: "" }, cab || {});
  S.f.items = items && items.length ? items : [itemVacio()];
}
function formFactura() {
  const c = S.f.cab, prods = S.productos.filter(p => p.activo);
  return `<section class="panel" id="frmF"><h2>Nueva factura</h2><div id="fErr"></div>
<b>1. Cliente</b><div class="g2"><label>Nombre o razón social *<input id="fc_cliente" list="dlCliF" value="${esc(c.cliente)}" maxlength="200"></label>
<label>NIT / Cédula<input id="fc_documento" value="${esc(c.documento)}" maxlength="60"></label>
<label>Dirección<input id="fc_direccion" value="${esc(c.direccion)}" maxlength="200"></label>
<label>Correo<input id="fc_correo" type="email" value="${esc(c.correo)}" maxlength="120"></label>
<label>Proyecto asociado<select id="fc_proyectoId"><option value="">— Ninguno —</option>${S.proyectos.map(p => `<option value="${p.id}" ${String(p.id) === String(c.proyectoId) ? "selected" : ""}>${esc(p.cli)} · ${esc(p.pro)}</option>`).join("")}</select></label></div>
<datalist id="dlCliF">${clientes().map(x => `<option value="${esc(x)}">`).join("")}</datalist>
<b>2. Ítems</b><div class="tabla"><table class="items"><tr><th>Producto / servicio</th><th>Descripción</th><th class="n">Cant.</th><th class="n">Precio unit.</th><th>IVA</th><th class="n">Total</th><th></th></tr>
${S.f.items.map((it, i) => `<tr data-i="${i}"><td><select class="it-prod" aria-label="Producto"><option value="">Ítem libre</option>${prods.map(p => `<option value="${p.id}" ${p.id === it.productoId ? "selected" : ""}>${esc(p.codigo)} · ${esc(p.nombre)}${p.tipo === "producto" ? ` (${p.stock} disp.)` : ""}</option>`).join("")}</select></td>
<td><input class="it-desc" value="${esc(it.descripcion)}" aria-label="Descripción" maxlength="200"></td>
<td><input class="it-cant n" type="number" min="1" step="1" value="${esc(it.cantidad)}" aria-label="Cantidad"></td>
<td><input class="it-prec n" type="number" min="0" step="1" value="${esc(it.precio)}" aria-label="Precio unitario"></td>
<td><select class="it-iva" aria-label="IVA">${L.TASAS_IVA.map(t => `<option value="${t}" ${t === it.iva ? "selected" : ""}>${t} %</option>`).join("")}</select></td>
<td class="n it-tot"></td><td><button class="btn sec it-del" type="button" title="Quitar ítem" aria-label="Quitar ítem">✕</button></td></tr>`).join("")}</table></div>
<div><button class="btn sec" id="fAdd" type="button">+ Agregar ítem</button></div>
<div class="totales" id="fTot"></div>
<label>Notas u observaciones<textarea id="fc_notas" rows="2" maxlength="1000">${esc(c.notas)}</textarea></label>
<div><button class="btn" id="fEmitir">Emitir factura</button> <button class="btn sec" id="fCancel">Cancelar</button></div></section>`;
}
function leerFactura() {
  ["cliente", "documento", "direccion", "correo", "proyectoId", "notas"].forEach(k => { S.f.cab[k] = val("#fc_" + k); });
  S.f.items = $$("#frmF tr[data-i]").map(tr => {
    const g = s => tr.querySelector(s).value, n = s => (g(s).trim() === "" ? NaN : Number(g(s)));
    return { productoId: g(".it-prod") ? Number(g(".it-prod")) : null, descripcion: g(".it-desc"), cantidad: n(".it-cant"), precio: n(".it-prec"), iva: Number(g(".it-iva")) };
  });
}
function totalesFactura() {
  const c = L.calcularFactura(S.f.items.map(it => Object.assign({}, it, { cantidad: it.cantidad || 0, precio: it.precio || 0 })));
  $$("#frmF tr[data-i]").forEach((tr, i) => { tr.querySelector(".it-tot").textContent = cop(c.lineas[i].total); });
  $("#fTot").innerHTML = `<div><span>Subtotal</span><b>${cop(c.subtotal)}</b></div><div><span>IVA</span><b>${cop(c.iva)}</b></div>
<div class="gran"><span>Total</span><b>${cop(c.total)}</b></div><small>${esc(L.pesosEnLetras(c.total))}</small>`;
}

/* ---------- Usuarios y empresa ---------- */
const permisosTexto = rol => (L.PERMISOS[rol] || []).map(p => NOMBRE_PERMISO[p] || p).join(", ");
function vUsuarios() {
  return `<div class="bar"><p class="note">Cada persona ingresa con su propio usuario. El rol define lo que puede ver y hacer.</p><span class="sp"></span>${S.us.editar ? "" : '<button class="btn" id="uNuevo">+ Nuevo usuario</button>'}</div>
${S.us.editar ? formUsuario() : ""}
<div class="tabla"><table><tr><th>Usuario</th><th>Nombre</th><th>Rol</th><th>Cliente asociado</th><th>Estado</th><th></th></tr>
${S.usuarios.map(u => `<tr><td><b>${esc(u.usuario)}</b></td><td>${esc(u.nombre)}</td><td>${esc(L.ROLES[u.rol] || u.rol)}</td><td>${esc(u.cliente || "—")}</td>
<td>${u.activo ? '<span class="badge b-entregado">Activo</span>' : '<span class="badge b-riesgo">Inactivo</span>'}</td>
<td class="acc"><button class="btn sec" data-u="${u.id}">Editar</button></td></tr>`).join("")}</table></div>`;
}
function formUsuario() {
  const nuevo = S.us.editar === "nuevo";
  const u = nuevo ? { usuario: "", nombre: "", rol: "gestor", cliente: "", activo: true } : S.usuarios.find(x => x.id === S.us.editar);
  if (!u) return "";
  return `<section class="panel" id="frmU"><h2>${nuevo ? "Nuevo usuario" : "Editar usuario " + esc(u.usuario)}</h2><div id="uErr"></div>
<div class="g2">${nuevo ? '<label>Usuario *<input id="uUsr" autocomplete="off" maxlength="30"></label>' : ""}
<label>Nombre completo *<input id="uNom" value="${esc(u.nombre)}" maxlength="80"></label>
<label>Rol<select id="uRol">${opts(L.ROLES, u.rol)}</select></label>
<label id="uCliL" class="${u.rol === "cliente" ? "" : "hid"}">Cliente asociado *<input id="uCli" list="dlCliU" value="${esc(u.cliente)}" maxlength="200"><small>Debe coincidir con el nombre del cliente en sus proyectos y facturas.</small></label>
<label>${nuevo ? "Contraseña *" : "Nueva contraseña (opcional)"}<input id="uCla" type="password" autocomplete="new-password"><small>Mínimo 8 caracteres, con letras y números.</small></label>
${nuevo ? "" : `<label class="chk"><input type="checkbox" id="uAct" ${u.activo ? "checked" : ""}> Cuenta activa</label>`}</div>
<datalist id="dlCliU">${clientes().map(x => `<option value="${esc(x)}">`).join("")}</datalist>
<p class="note">Permisos del rol: <span id="uPerm">${esc(permisosTexto(u.rol))}</span>.</p>
<div><button class="btn" id="uGuardar">Guardar</button> <button class="btn sec" id="uCancel">Cancelar</button></div></section>`;
}
const CAMPOS_EMPRESA = [["empresa_nombre", "Nombre o razón social *"], ["empresa_nit", "NIT"], ["empresa_direccion", "Dirección"],
  ["empresa_ciudad", "Ciudad"], ["empresa_telefono", "Teléfono"], ["empresa_correo", "Correo"], ["factura_prefijo", "Prefijo de factura *"]];
function vEmpresa() {
  const e = S.empresa;
  return `<section class="panel" id="frmE"><h2>Datos de la empresa</h2><p class="note">Aparecen en el encabezado de las facturas impresas.</p><div id="eErrE"></div>
<div class="g2">${CAMPOS_EMPRESA.map(c => `<label>${c[1]}<input id="e_${c[0]}" value="${esc(e[c[0]] || "")}" maxlength="${c[0] === "factura_prefijo" ? 6 : 300}"></label>`).join("")}</div>
<label>Pie de página de la factura<textarea id="e_factura_pie" rows="2" maxlength="300">${esc(e.factura_pie || "")}</textarea></label>
<p class="note">Si cambias el prefijo, la numeración de ese prefijo empieza en 1 (o continúa donde iba si ya se usó).</p>
<div><button class="btn" id="eGuardar">Guardar</button></div></section>`;
}

/* ---------- Render principal ---------- */
const VISTA_FN = { proyectos: vProyectos, mis: vMis, inventario: vInventario, facturas: vFacturas, usuarios: vUsuarios, empresa: vEmpresa };
function render() {
  const nav = $("#nav"), usr = $("#usr");
  if (!S.u) {
    nav.hidden = true; usr.innerHTML = ""; renderChat();
    $("#app").innerHTML = vLogin(); bindLogin(); return;
  }
  const vs = VISTAS.filter(v => ok(v[2]));
  if (!vs.some(v => v[0] === S.vista)) S.vista = vs.length ? vs[0][0] : "";
  nav.hidden = false;
  nav.innerHTML = vs.map(v => `<button data-v="${v[0]}" class="${v[0] === S.vista ? "on" : ""}">${v[1]}</button>`).join("");
  usr.innerHTML = `<span class="quien">${esc(S.u.nombre)}<small>${esc(L.ROLES[S.u.rol])}</small></span>
<button class="btn sec" id="bCuenta">Mi cuenta</button><button class="btn sec" id="bSalir">Salir</button>`;
  $("#app").innerHTML = (S.cuenta ? vCuenta() : "") + (VISTA_FN[S.vista] ? VISTA_FN[S.vista]() : '<p class="note">Tu rol no tiene vistas disponibles.</p>');
  bind();
  renderChat();
}

/* ---------- Eventos ---------- */
function bindLogin() {
  $("#lU").focus();
  $("#fLogin").onsubmit = async ev => {
    ev.preventDefault();
    $("#lBtn").disabled = true;
    const u = await intentar(() => api.post("/api/login", { usuario: val("#lU"), clave: val("#lC") }), "#lErr");
    if (u) await entrar(u); else { $("#lBtn").disabled = false; $("#lC").value = ""; $("#lC").focus(); }
  };
}
const on = (s, ev, fn) => { const el = $(s); if (el) el[ev] = fn; };
function bind() {
  $("#bSalir").onclick = salir;
  $("#bCuenta").onclick = () => { S.cuenta = !S.cuenta; render(); if (S.cuenta) $("#cAct").focus(); };
  on("#cCerrar", "onclick", () => { S.cuenta = false; render(); });
  on("#cGuardar", "onclick", async () => {
    if (val("#cNue") !== val("#cCon")) return errorLocal("#cErr", ["La confirmación no coincide con la nueva contraseña."]);
    const e = L.validarClave(val("#cNue"));
    if (e.length) return errorLocal("#cErr", e);
    if (await intentar(() => api.post("/api/clave", { actual: val("#cAct"), nueva: val("#cNue") }), "#cErr")) {
      S.cuenta = false; render(); toast("Contraseña actualizada.");
    }
  });
  ({ proyectos: bindProyectos, inventario: bindInventario, facturas: bindFacturas, usuarios: bindUsuarios, empresa: bindEmpresa }[S.vista] || (() => {}))();
}

function bindProyectos() {
  const f = S.p;
  on("#fc", "onchange", e => { f.fc = e.target.value; render(); });
  on("#fe", "onchange", e => { f.fe = e.target.value; render(); });
  on("#fp", "onchange", e => { f.fp = e.target.value; render(); });
  on("#add", "onclick", () => { f.adding = true; f.sel = null; render(); $("#nc").focus(); });
  on("#cl", "onclick", () => { f.sel = null; render(); });
  on("#nx", "onclick", () => { f.adding = false; render(); });
  on("#sg", "onclick", async () => {
    const p = S.proyectos.find(x => x.id === f.sel), n = val("#se");
    if (n === p.est) return errorLocal("#eErr", ["Selecciona un estado diferente al actual."]);
    if (await intentar(() => api.post(`/api/proyectos/${p.id}/estado`, { estado: n, comentario: val("#sc").trim() }), "#eErr")) { await recargar(); toast("Estado actualizado."); }
  });
  on("#pg", "onclick", async () => {
    const p = S.proyectos.find(x => x.id === f.sel), m = num("#pm"), e = L.validarPago(p, m);
    if (e.length) return errorLocal("#pgErr", e);
    if (await intentar(() => api.post(`/api/proyectos/${p.id}/pagos`, { monto: m, concepto: val("#pc").trim() }), "#pgErr")) { await recargar(); toast("Pago registrado."); }
  });
  on("#facturarP", "onclick", () => {
    const p = S.proyectos.find(x => x.id === f.sel), s = L.saldo(p);
    nuevaFactura({ cliente: p.cli, proyectoId: p.id }, [{ productoId: null, descripcion: (s > 0 ? "Abono proyecto: " : "Proyecto: ") + p.pro, cantidad: 1, precio: s, iva: 0 }]);
    S.vista = "facturas"; render(); $("#frmF").scrollIntoView({ behavior: "smooth" });
  });
  on("#ns", "onclick", async () => {
    const d = { cliente: val("#nc"), ciudad: val("#nu"), descripcion: val("#np"), entrega: val("#nf"), responsable: val("#nr"), total: num("#nt") || 0, anticipo: num("#na") || 0 };
    const e = L.validarProyecto(d);
    if (e.length) return errorLocal("#nErr", e);
    if (await intentar(() => api.post("/api/proyectos", d), "#nErr")) { f.adding = false; await recargar(); toast("Proyecto creado."); }
  });
  if (f.sel && $("#det")) $("#det").scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function bindInventario() {
  const i = S.i;
  on("#iq", "oninput", e => { i.q = e.target.value; $("#iLista").innerHTML = listaProductos(); });
  on("#itp", "onchange", e => { i.tipo = e.target.value; $("#iLista").innerHTML = listaProductos(); });
  on("#ib", "onchange", e => { i.bajos = e.target.checked; $("#iLista").innerHTML = listaProductos(); });
  on("#iNuevo", "onclick", () => { i.editar = "nuevo"; i.mov = null; render(); $("#pCod").focus(); });
  on("#pCancel", "onclick", () => { i.editar = null; render(); });
  on("#pTipo", "onchange", e => $$(".solo-prod").forEach(el => el.classList.toggle("hid", e.target.value !== "producto")));
  on("#pGuardar", "onclick", async () => {
    const nuevo = i.editar === "nuevo", tipo = val("#pTipo");
    const d = { codigo: val("#pCod").trim().toUpperCase(), nombre: val("#pNom"), tipo, precio: num("#pPre"), iva: Number(val("#pIva")),
      stock: nuevo ? (tipo === "producto" ? num("#pSto") : 0) : undefined, stockMin: tipo === "producto" ? num("#pMin") : 0,
      activo: nuevo ? true : $("#pAct").checked };
    const e = L.validarProducto(d, nuevo);
    if (e.length) return errorLocal("#prErr", e);
    const r = await intentar(() => (nuevo ? api.post("/api/productos", d) : api.put(`/api/productos/${i.editar}`, d)), "#prErr");
    if (r) { i.editar = null; await recargar(); toast(nuevo ? "Producto creado." : "Producto actualizado."); }
  });
  on("#mCerrar", "onclick", () => { i.mov = null; render(); });
  on("#mTipo", "onchange", e => { $("#mLbl").textContent = e.target.value === "ajuste" ? "Nuevo stock (conteo físico)" : "Cantidad"; });
  on("#mReg", "onclick", async () => {
    const p = S.productos.find(x => x.id === i.mov), tipo = val("#mTipo"), cant = num("#mCant"), e = L.validarMovimiento(p, tipo, cant);
    if (e.length) return errorLocal("#mErr", e);
    if (await intentar(() => api.post(`/api/productos/${p.id}/movimientos`, { tipo, cantidad: cant, motivo: val("#mMot").trim() }), "#mErr")) {
      await abrirMovimientos(p.id); toast("Movimiento registrado.");
    }
  });
}
async function abrirMovimientos(id) {
  const movs = await intentar(() => api.get(`/api/productos/${id}/movimientos`));
  if (!movs) return;
  S.i.mov = id; S.i.movs = movs; S.i.editar = null;
  await recargar();
  if ($("#panM")) $("#panM").scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function bindFacturas() {
  on("#fq", "oninput", e => { S.f.q = e.target.value; $("#fLista").innerHTML = tablaFacturas(facturasFiltradas()); });
  on("#fNueva", "onclick", () => { nuevaFactura(); render(); $("#fc_cliente").focus(); });
  const frm = $("#frmF");
  if (!frm) return;
  totalesFactura();
  frm.oninput = () => { leerFactura(); totalesFactura(); };
  frm.onchange = e => {
    if (e.target.classList.contains("it-prod")) {
      const tr = e.target.closest("tr"), p = S.productos.find(x => x.id === Number(e.target.value));
      if (p) { tr.querySelector(".it-desc").value = p.nombre; tr.querySelector(".it-prec").value = p.precio; tr.querySelector(".it-iva").value = p.iva; }
    }
    leerFactura(); totalesFactura();
  };
  frm.onclick = e => {
    const del = e.target.closest(".it-del");
    if (!del) return;
    leerFactura();
    S.f.items.splice(Number(del.closest("tr").dataset.i), 1);
    if (!S.f.items.length) S.f.items.push(itemVacio());
    render();
  };
  on("#fAdd", "onclick", () => { leerFactura(); S.f.items.push(itemVacio()); render(); $$("#frmF .it-prod").pop().focus(); });
  on("#fCancel", "onclick", () => { S.f.nueva = false; render(); });
  on("#fEmitir", "onclick", async () => {
    leerFactura();
    const prods = {};
    S.productos.forEach(p => { prods[p.id] = p; });
    const d = Object.assign({}, S.f.cab, { proyectoId: S.f.cab.proyectoId ? Number(S.f.cab.proyectoId) : null, items: S.f.items });
    const e = L.validarFactura(d, prods);
    if (e.length) return errorLocal("#fErr", e);
    if (!confirm("¿Emitir la factura por " + cop(L.calcularFactura(d.items).total) + " a " + d.cliente + "? Una vez emitida solo se puede anular.")) return;
    const w = window.open("", "_blank"); // se abre ahora para que el navegador no la bloquee
    const f = await intentar(() => api.post("/api/facturas", d), "#fErr");
    if (!f) { if (w) w.close(); return; }
    S.f.nueva = false;
    await recargar();
    if (w) w.location.href = "factura.html?id=" + f.id + "&imprimir=1";
    toast("Factura " + f.numero + " emitida.");
  });
}

function bindUsuarios() {
  on("#uNuevo", "onclick", () => { S.us.editar = "nuevo"; render(); $("#uUsr").focus(); });
  on("#uCancel", "onclick", () => { S.us.editar = null; render(); });
  on("#uRol", "onchange", e => { $("#uCliL").classList.toggle("hid", e.target.value !== "cliente"); $("#uPerm").textContent = permisosTexto(e.target.value); });
  on("#uGuardar", "onclick", async () => {
    const nuevo = S.us.editar === "nuevo";
    const d = { usuario: nuevo ? val("#uUsr").trim() : undefined, nombre: val("#uNom"), rol: val("#uRol"), cliente: val("#uCli"), clave: val("#uCla"),
      activo: nuevo ? true : $("#uAct").checked };
    const e = L.validarUsuario(d, nuevo);
    if (e.length) return errorLocal("#uErr", e);
    const r = await intentar(() => (nuevo ? api.post("/api/usuarios", d) : api.put(`/api/usuarios/${S.us.editar}`, d)), "#uErr");
    if (r) { S.us.editar = null; await recargar(); toast(nuevo ? "Usuario creado." : "Usuario actualizado."); }
  });
}

function bindEmpresa() {
  on("#eGuardar", "onclick", async () => {
    const d = {};
    CAMPOS_EMPRESA.forEach(c => { d[c[0]] = val("#e_" + c[0]); });
    d.factura_pie = val("#e_factura_pie");
    d.factura_prefijo = d.factura_prefijo.trim().toUpperCase();
    const r = await intentar(() => api.put("/api/empresa", d), "#eErrE");
    if (r) { S.empresa = r; render(); toast("Datos de la empresa guardados."); }
  });
}

/* Clics en elementos de listas (delegados: las listas se redibujan al filtrar). */
$("#app").addEventListener("click", async e => {
  const t = e.target.closest("[data-id],[data-mov],[data-edit],[data-anular],[data-u]");
  if (!t || !S.u) return;
  if (t.dataset.id) { S.p.sel = Number(t.dataset.id); S.p.adding = false; render(); }
  else if (t.dataset.mov) abrirMovimientos(Number(t.dataset.mov));
  else if (t.dataset.edit) { S.i.editar = Number(t.dataset.edit); S.i.mov = null; render(); $("#frmP").scrollIntoView({ behavior: "smooth", block: "nearest" }); }
  else if (t.dataset.u) { S.us.editar = Number(t.dataset.u); render(); $("#frmU").scrollIntoView({ behavior: "smooth", block: "nearest" }); }
  else if (t.dataset.anular) {
    const f = S.facturas.find(x => x.id === Number(t.dataset.anular));
    const motivo = prompt("Motivo de la anulación de la factura " + f.numero + " (las unidades vuelven al inventario):");
    if (motivo === null) return;
    if (!motivo.trim()) return toast("Debes indicar el motivo de la anulación.", true);
    if (await intentar(() => api.post(`/api/facturas/${f.id}/anular`, { motivo }))) { await recargar(); toast("Factura " + f.numero + " anulada."); }
  }
});
$("#app").addEventListener("keydown", e => { if (e.key === "Enter" && e.target.classList.contains("row")) e.target.click(); });
$("#nav").addEventListener("click", e => {
  const b = e.target.closest("[data-v]");
  if (b) { S.vista = b.dataset.v; render(); }
});

/* ---------- Asistente (chatbot) ---------- */
function sugerencias() {
  if (S.u.rol === "cliente") return ["¿Cuándo se entrega mi proyecto?", "¿Cuánto me falta por pagar?", "¿Qué facturas tengo?"];
  const s = ["¿Qué proyectos están por vencer?"];
  if (ok("ver_inventario")) s.push("¿Qué productos tienen stock bajo?");
  if (ok("ver_pagos")) s.push("¿Cuánto saldo pendiente hay por cliente?");
  if (ok("emitir_factura")) s.push("¿Cómo emito una factura?");
  return s;
}
/* Respuesta de la IA: se escapa todo y luego se permiten solo negritas (**texto**) y viñetas. */
const formatoIA = t => esc(t).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/^[*-] /gm, "• ");
function pintarChat() {
  const c = S.chat, box = $("#chatMsgs");
  if (!box) return;
  let h = "";
  if (c.estado && !c.estado.activo) h += `<div class="msg sis">El asistente con IA aún no está configurado. El administrador debe definir <code>CHAT_API_KEY</code> en el archivo <code>.env</code> del servidor (ver README).</div>`;
  if (!c.mensajes.length) h += `<div class="msg asis">Hola, ${esc(S.u.nombre.split(" ")[0])}. Puedo responder preguntas sobre ${S.u.rol === "cliente" ? "tus proyectos, pagos y facturas" : "proyectos, inventario y facturas"}.</div>
<div class="sug">${sugerencias().map(s => `<button type="button" data-sug="${esc(s)}">${esc(s)}</button>`).join("")}</div>`;
  h += c.mensajes.map(m => `<div class="msg ${m.rol === "usuario" ? "yo" : m.error ? "sis" : "asis"}">${m.rol === "usuario" ? esc(m.texto) : formatoIA(m.texto)}</div>`).join("");
  if (c.cargando) h += '<div class="msg asis escribiendo">Escribiendo…</div>';
  box.innerHTML = h;
  box.scrollTop = box.scrollHeight;
  $("#chatIn").disabled = c.cargando;
}
async function enviarChat(texto) {
  const c = S.chat;
  texto = texto.trim();
  if (!texto || c.cargando) return;
  c.mensajes.push({ rol: "usuario", texto });
  c.cargando = true; pintarChat();
  try {
    const r = await api.post("/api/chat", { mensajes: c.mensajes.filter(m => !m.error) });
    c.mensajes.push({ rol: "asistente", texto: r.texto });
  } catch (e) {
    if (e.estado === 401) { c.cargando = false; salirLocal(); return; }
    c.mensajes.push({ rol: "asistente", texto: e.message, error: true });
  }
  c.cargando = false; pintarChat();
  $("#chatIn").focus();
}
function renderChat() {
  const cont = $("#chat");
  if (!S.u || !ok("usar_chat")) { cont.innerHTML = ""; cont.dataset.listo = ""; return; }
  if (cont.dataset.listo === String(S.u.id)) return;
  cont.dataset.listo = String(S.u.id);
  cont.innerHTML = `<button id="chatBtn" class="chat-btn" aria-expanded="false" aria-controls="chatPanel">Asistente</button>
<section id="chatPanel" class="chat-panel" hidden aria-label="Asistente virtual"><header><b>Asistente GesslerTrack</b><button id="chatX" aria-label="Cerrar asistente">✕</button></header>
<div id="chatMsgs" class="chat-msgs" aria-live="polite"></div>
<form id="chatF"><input id="chatIn" placeholder="Escribe tu pregunta…" autocomplete="off" maxlength="2000" aria-label="Pregunta"><button class="btn" type="submit">Enviar</button></form></section>`;
  const abrir = async v => {
    S.chat.abierto = v; $("#chatPanel").hidden = !v; $("#chatBtn").hidden = v; $("#chatBtn").setAttribute("aria-expanded", String(v));
    if (!v) return;
    if (!S.chat.estado) S.chat.estado = await intentar(() => api.get("/api/chat/estado")) || { activo: false };
    pintarChat(); $("#chatIn").focus();
  };
  $("#chatBtn").onclick = () => abrir(true);
  $("#chatX").onclick = () => abrir(false);
  $("#chatF").onsubmit = e => { e.preventDefault(); const t = $("#chatIn").value; $("#chatIn").value = ""; enviarChat(t); };
  $("#chatMsgs").onclick = e => { const b = e.target.closest("[data-sug]"); if (b) enviarChat(b.dataset.sug); };
}

/* ---------- Inicio: recupera la sesión si la cookie sigue vigente ---------- */
(async function iniciar() {
  try { const u = await api.get("/api/sesion"); await entrar(u); }
  catch (e) { if (e.estado !== 401) toast(e.message, true); render(); }
})();
})();
