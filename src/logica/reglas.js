/* Capa de lógica de negocio — Gessler Track
 * Reglas de proyectos, pagos, entregas, permisos por rol, usuarios, inventario y facturación.
 * Funciones puras: no tocan el DOM ni la base de datos, por eso se prueban de forma aislada (tests/)
 * y se comparten entre el navegador y el servidor.
 */
(function (global) {
  "use strict";
  const DIA = 86400000;
  const ESTADOS = { curso: "En curso", riesgo: "En riesgo", entregado: "Entregado", pagado: "Pagado" };
  const DIAS_ALERTA = 5;

  /* Permisos por rol (HU Acceso). El servidor los aplica en cada petición; la interfaz solo los refleja. */
  const ROLES = { administrador: "Administrador", gestor: "Gestor", desarrollador: "Desarrollador", cliente: "Cliente" };
  const GESTION = ["ver_equipo", "crear_proyecto", "cambiar_estado", "registrar_pago", "ver_pagos",
    "ver_inventario", "gestionar_inventario", "ver_facturas", "emitir_factura", "anular_factura", "usar_chat"];
  const PERMISOS = {
    administrador: GESTION.concat(["gestionar_usuarios", "configurar_empresa"]),
    gestor: GESTION.slice(),
    desarrollador: ["ver_equipo", "cambiar_estado", "ver_inventario", "usar_chat"],
    cliente: ["ver_cliente", "ver_pagos", "ver_facturas", "usar_chat"]
  };
  const puede = (rol, accion) => (Object.prototype.hasOwnProperty.call(PERMISOS, rol) ? PERMISOS[rol] : []).includes(accion);

  /* Pagos */
  const pagado = p => p.pag.reduce((a, x) => a + x[1], 0);
  const saldo = p => Math.max(0, p.tot - pagado(p));
  const porcentajePagado = p => (p.tot > 0 ? Math.min(100, Math.round(pagado(p) / p.tot * 100)) : 0);

  /* Entregas */
  const diasRestantes = (p, ahora) => Math.ceil((p.due - ahora) / DIA);
  const proximoAVencer = (p, ahora) =>
    p.est !== "entregado" && p.est !== "pagado" && diasRestantes(p, ahora) <= DIAS_ALERTA;

  /* Indicadores del tablero (HU Seguimiento) */
  const indicadores = (lista, ahora) => ({
    activos: lista.filter(p => p.est === "curso" || p.est === "riesgo").length,
    pendiente: lista.reduce((a, p) => a + saldo(p), 0),
    porVencer: lista.filter(p => proximoAVencer(p, ahora)).length
  });

  /* Filtros: ciudad, estado y estado de pago ("pend" | "ok") */
  const filtrar = (lista, f) => lista.filter(p =>
    (!f.ciudad || p.ciu === f.ciudad) &&
    (!f.estado || p.est === f.estado) &&
    (!f.pago || (f.pago === "pend" ? pagado(p) < p.tot : pagado(p) >= p.tot)));

  /* Validaciones (HU Clientes / Proyectos): devuelven lista de mensajes; vacía = válido */
  const vacio = v => v === undefined || v === null || !String(v).trim();
  const entero = n => Number.isInteger(n);

  function validarProyecto(d) {
    const e = [];
    if (vacio(d.cliente)) e.push("El nombre del cliente es obligatorio.");
    if (!(d.total > 0)) e.push("El valor total debe ser mayor que cero.");
    if (d.anticipo < 0) e.push("El anticipo no puede ser negativo.");
    if (d.total > 0 && d.anticipo > d.total) e.push("El anticipo no puede superar el valor total.");
    if (d.entrega && isNaN(new Date(d.entrega + "T12:00").getTime())) e.push("La fecha de entrega no es válida.");
    return e;
  }
  function validarPago(p, monto) {
    const e = [];
    if (!(monto > 0)) e.push("El monto del pago debe ser mayor que cero.");
    else if (monto > saldo(p)) e.push("El pago supera el saldo pendiente (" + cop(saldo(p)) + ").");
    return e;
  }
  const validarEstado = est => (Object.prototype.hasOwnProperty.call(ESTADOS, est) ? [] : ["Estado no reconocido."]);

  /* Operaciones de dominio: devuelven el proyecto actualizado */
  function crearProyecto(d, id, ahora) {
    return {
      id, cli: d.cliente.trim(), pro: (d.descripcion || "").trim() || "Proyecto web",
      ciu: (d.ciudad || "").trim() || "—", est: "curso", res: (d.responsable || "").trim() || "—",
      due: d.entrega ? new Date(d.entrega + "T12:00").getTime() : ahora + 30 * DIA,
      tot: d.total, pag: d.anticipo > 0 ? [["Anticipo", d.anticipo, ahora]] : [],
      log: [["Proyecto creado", ahora]]
    };
  }
  function cambiarEstado(p, nuevo, comentario, ahora) {
    p.log.unshift([ESTADOS[p.est] + " → " + ESTADOS[nuevo] + (comentario ? ": " + comentario : ""), ahora]);
    p.est = nuevo;
    return p;
  }
  function registrarPago(p, concepto, monto, ahora) {
    p.pag.push([concepto || "Abono", monto, ahora]);
    p.log.unshift(["Pago registrado: " + (concepto || "Abono") + " " + cop(monto), ahora]);
    if (saldo(p) === 0 && p.est === "entregado") cambiarEstado(p, "pagado", "saldo completado", ahora);
    return p;
  }

  /* Usuarios (HU Acceso) */
  function validarClave(c) {
    if (typeof c !== "string" || c.length < 8) return ["La contraseña debe tener al menos 8 caracteres."];
    if (!/[A-Za-zÁÉÍÓÚÑáéíóúñ]/.test(c) || !/\d/.test(c)) return ["La contraseña debe combinar letras y números."];
    return [];
  }
  function validarUsuario(d, nuevo) {
    const e = [];
    if (nuevo && !/^[A-Za-z0-9._-]{3,30}$/.test(d.usuario || ""))
      e.push("El usuario debe tener de 3 a 30 caracteres: letras, números, punto, guion o guion bajo.");
    if (vacio(d.nombre)) e.push("El nombre es obligatorio.");
    if (!Object.prototype.hasOwnProperty.call(ROLES, d.rol)) e.push("Rol no reconocido.");
    if (d.rol === "cliente" && vacio(d.cliente)) e.push("Un usuario cliente debe estar asociado al nombre de un cliente.");
    if (nuevo || d.clave) e.push(...validarClave(d.clave));
    return e;
  }

  /* Inventario (HU Inventario) */
  const TIPOS_PRODUCTO = { producto: "Producto", servicio: "Servicio" };
  const TIPOS_MOVIMIENTO = { entrada: "Entrada", salida: "Salida", ajuste: "Ajuste" };
  const TASAS_IVA = [0, 5, 19];

  function validarProducto(d, nuevo) {
    const e = [];
    if (vacio(d.codigo)) e.push("El código es obligatorio.");
    if (vacio(d.nombre)) e.push("El nombre es obligatorio.");
    if (!Object.prototype.hasOwnProperty.call(TIPOS_PRODUCTO, d.tipo)) e.push("El tipo debe ser producto o servicio.");
    if (!entero(d.precio) || d.precio < 0) e.push("El precio debe ser un valor entero mayor o igual a cero.");
    if (!TASAS_IVA.includes(d.iva)) e.push("El IVA debe ser 0 %, 5 % o 19 %.");
    if (d.tipo === "producto") {
      if (nuevo && (!entero(d.stock) || d.stock < 0)) e.push("El stock inicial debe ser un entero mayor o igual a cero.");
      if (!entero(d.stockMin) || d.stockMin < 0) e.push("El stock mínimo debe ser un entero mayor o igual a cero.");
    }
    return e;
  }
  function validarMovimiento(prod, tipo, cantidad) {
    if (prod.tipo !== "producto") return ["Los servicios no manejan inventario."];
    if (!Object.prototype.hasOwnProperty.call(TIPOS_MOVIMIENTO, tipo)) return ["Tipo de movimiento no reconocido."];
    if (tipo === "ajuste") return entero(cantidad) && cantidad >= 0 ? [] : ["El stock del ajuste debe ser un entero mayor o igual a cero."];
    if (!entero(cantidad) || cantidad <= 0) return ["La cantidad debe ser un entero mayor que cero."];
    if (tipo === "salida" && cantidad > prod.stock) return ["La salida supera el stock disponible (" + prod.stock + ")."];
    return [];
  }
  /* Stock resultante: la entrada suma, la salida resta y el ajuste fija el conteo físico. */
  const stockTras = (prod, tipo, cantidad) =>
    tipo === "entrada" ? prod.stock + cantidad : tipo === "salida" ? prod.stock - cantidad : cantidad;
  const stockBajo = p => p.tipo === "producto" && p.activo !== false && p.stock <= p.stockMin;
  function indicadoresInventario(lista) {
    const act = lista.filter(p => p.activo !== false), fis = act.filter(p => p.tipo === "producto");
    return {
      productos: act.length,
      unidades: fis.reduce((a, p) => a + p.stock, 0),
      valor: fis.reduce((a, p) => a + p.stock * p.precio, 0),
      bajos: act.filter(stockBajo).length
    };
  }

  /* Facturación (HU Facturas) */
  function calcularFactura(items) {
    const lineas = items.map(it => {
      const base = it.cantidad * it.precio, valorIva = Math.round(base * it.iva / 100);
      return Object.assign({}, it, { base, valorIva, total: base + valorIva });
    });
    const subtotal = lineas.reduce((a, l) => a + l.base, 0), iva = lineas.reduce((a, l) => a + l.valorIva, 0);
    return { lineas, subtotal, iva, total: subtotal + iva };
  }
  /* productos: objeto { id: producto } con los productos referenciados por los ítems. */
  function validarFactura(d, productos) {
    const e = [];
    if (vacio(d.cliente)) e.push("El nombre del cliente es obligatorio.");
    if (d.correo && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.correo)) e.push("El correo del cliente no es válido.");
    if (!Array.isArray(d.items) || !d.items.length) { e.push("La factura debe tener al menos un ítem."); return e; }
    const pedido = {};
    d.items.forEach((it, i) => {
      const n = "Ítem " + (i + 1) + ": ";
      if (vacio(it.descripcion)) e.push(n + "la descripción es obligatoria.");
      if (!entero(it.cantidad) || it.cantidad <= 0) e.push(n + "la cantidad debe ser un entero mayor que cero.");
      if (!entero(it.precio) || it.precio < 0) e.push(n + "el precio debe ser un entero mayor o igual a cero.");
      if (!TASAS_IVA.includes(it.iva)) e.push(n + "el IVA debe ser 0 %, 5 % o 19 %.");
      if (it.productoId !== null && it.productoId !== undefined) {
        const p = productos[it.productoId];
        if (!p || p.activo === false) e.push(n + "el producto no existe o está inactivo.");
        else if (p.tipo === "producto" && entero(it.cantidad)) pedido[p.id] = (pedido[p.id] || 0) + it.cantidad;
      }
    });
    Object.keys(pedido).forEach(id => {
      const p = productos[id];
      if (pedido[id] > p.stock) e.push("Stock insuficiente de " + p.nombre + ": se piden " + pedido[id] + " y hay " + p.stock + ".");
    });
    return e;
  }
  const numeroFactura = (prefijo, n) => prefijo + "-" + String(n).padStart(6, "0");

  /* Valor en letras para la factura: 1250000 → "Un millón doscientos cincuenta mil pesos M/CTE" */
  const UNI = ["", "uno", "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve", "diez", "once", "doce",
    "trece", "catorce", "quince", "dieciséis", "diecisiete", "dieciocho", "diecinueve", "veinte", "veintiuno", "veintidós",
    "veintitrés", "veinticuatro", "veinticinco", "veintiséis", "veintisiete", "veintiocho", "veintinueve"];
  const DEC = ["", "", "", "treinta", "cuarenta", "cincuenta", "sesenta", "setenta", "ochenta", "noventa"];
  const CEN = ["", "ciento", "doscientos", "trescientos", "cuatrocientos", "quinientos", "seiscientos", "setecientos",
    "ochocientos", "novecientos"];
  const apocopar = s => s.replace(/veintiuno$/, "veintiún").replace(/uno$/, "un");
  function menorMil(x) {
    if (x === 100) return "cien";
    const r = x % 100;
    let s = CEN[Math.floor(x / 100)];
    if (r) s += (s ? " " : "") + (r < 30 ? UNI[r] : DEC[Math.floor(r / 10)] + (r % 10 ? " y " + UNI[r % 10] : ""));
    return s;
  }
  function enLetras(n) {
    n = Math.floor(Math.abs(n));
    if (n === 0) return "cero";
    const mill = Math.floor(n / 1e6), miles = Math.floor(n / 1000) % 1000, resto = n % 1000, s = [];
    if (mill) s.push(mill === 1 ? "un millón" : apocopar(enLetras(mill)) + " millones");
    if (miles) s.push(miles === 1 ? "mil" : apocopar(menorMil(miles)) + " mil");
    if (resto) s.push(menorMil(resto));
    return s.join(" ");
  }
  function pesosEnLetras(n) {
    const t = apocopar(enLetras(n)) + (n >= 1e6 && n % 1e6 === 0 ? " de pesos" : " pesos") + " M/CTE";
    return t.charAt(0).toUpperCase() + t.slice(1);
  }

  /* Utilidades de seguridad y formato */
  const escapar = s => String(s).replace(/[&<>"']/g, c =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  function cop(n) { return "$" + Math.round(n).toLocaleString("es-CO"); }

  global.GT = global.GT || {};
  global.GT.logica = {
    DIA, ESTADOS, ROLES, PERMISOS, DIAS_ALERTA, puede, pagado, saldo, porcentajePagado,
    diasRestantes, proximoAVencer, indicadores, filtrar, validarProyecto, validarPago, validarEstado,
    crearProyecto, cambiarEstado, registrarPago,
    validarClave, validarUsuario,
    TIPOS_PRODUCTO, TIPOS_MOVIMIENTO, TASAS_IVA, validarProducto, validarMovimiento, stockTras, stockBajo, indicadoresInventario,
    calcularFactura, validarFactura, numeroFactura, enLetras, pesosEnLetras,
    escapar, cop
  };
})(typeof window !== "undefined" ? window : globalThis);
