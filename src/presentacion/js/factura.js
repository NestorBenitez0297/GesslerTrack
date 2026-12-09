/* Factura imprimible — Gessler Track
 * Muestra una factura emitida con formato de impresión (tamaño carta). El navegador la imprime o la guarda como PDF.
 */
(function () {
"use strict";
const L = GT.logica, esc = L.escapar, cop = L.cop;
const $ = s => document.querySelector(s);
const fecha = t => new Date(t).toLocaleDateString("es-CO", { day: "2-digit", month: "long", year: "numeric" });
const linea = (etq, v) => (v ? `<div><span>${etq}</span> ${esc(v)}</div>` : "");

function pintar(f, e) {
  document.title = f.numero + " — " + e.empresa_nombre;
  $("#factura").innerHTML = `${f.estado === "anulada" ? '<div class="sello">ANULADA</div>' : ""}
<header class="cab">
  <div class="emisor"><h1>${esc(e.empresa_nombre)}</h1>
    ${linea("NIT", e.empresa_nit)}${linea("", [e.empresa_direccion, e.empresa_ciudad].filter(Boolean).join(", "))}
    ${linea("Tel.", e.empresa_telefono)}${linea("", e.empresa_correo)}</div>
  <div class="doc"><b>FACTURA DE VENTA</b><div class="num">${esc(f.numero)}</div>
    <div><span>Fecha de emisión</span> ${fecha(f.fecha)}</div><div><span>Estado</span> ${f.estado === "emitida" ? "Emitida" : "Anulada"}</div></div>
</header>
<section class="cliente"><h2>Cliente</h2>
  <div class="g"><div><span>Nombre / razón social</span><b>${esc(f.cliente)}</b></div>
  <div><span>NIT / C.C.</span><b>${esc(f.documento || "—")}</b></div>
  <div><span>Dirección</span><b>${esc(f.direccion || "—")}</b></div>
  <div><span>Correo</span><b>${esc(f.correo || "—")}</b></div></div>
</section>
<table class="items"><thead><tr><th>#</th><th>Descripción</th><th class="n">Cant.</th><th class="n">Valor unitario</th><th class="n">IVA</th><th class="n">Total</th></tr></thead>
<tbody>${f.lineas.map((l, i) => `<tr><td>${i + 1}</td><td>${esc(l.descripcion)}</td><td class="n">${l.cantidad}</td><td class="n">${cop(l.precio)}</td>
<td class="n">${l.iva} %<br><small>${cop(l.valorIva)}</small></td><td class="n">${cop(l.total)}</td></tr>`).join("")}</tbody></table>
<section class="resumen">
  <div class="letras"><span>Valor en letras</span><b>${esc(L.pesosEnLetras(f.total))}</b>
    ${f.notas ? `<span>Observaciones</span><p>${esc(f.notas)}</p>` : ""}
    ${f.estado === "anulada" ? `<span>Motivo de anulación</span><p>${esc(f.anulacion)}</p>` : ""}</div>
  <table class="tot"><tr><td>Subtotal</td><td class="n">${cop(f.subtotal)}</td></tr><tr><td>IVA</td><td class="n">${cop(f.iva)}</td></tr>
  <tr class="gran"><td>Total a pagar</td><td class="n">${cop(f.total)}</td></tr></table>
</section>
<section class="firmas"><div>Elaboró: ${esc(f.usuario)}</div><div>Recibí conforme (firma y sello)</div></section>
<footer>${esc(e.factura_pie || "")}</footer>`;
}

(async function () {
  const id = Number(new URLSearchParams(location.search).get("id"));
  try {
    if (!(id > 0)) throw new Error("Falta el número de la factura.");
    const [f, e] = await Promise.all([GT.api.get("/api/facturas/" + id), GT.api.get("/api/empresa")]);
    pintar(f, e);
    $("#imprimir").onclick = () => window.print();
    if (new URLSearchParams(location.search).get("imprimir") === "1") setTimeout(() => window.print(), 300);
  } catch (err) {
    $("#factura").innerHTML = `<p class="error">${esc(err.estado === 401 ? "Inicia sesión en la aplicación para ver la factura." : err.message)}</p>`;
    $("#imprimir").hidden = true;
  }
})();
})();
