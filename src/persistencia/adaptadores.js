/* Adaptadores de base de datos — Gessler Track
 * El repositorio escribe SQL estándar con parámetros "?" y usa esta interfaz común:
 *   consulta(sql, params) → filas · ejecutar(sql) → DDL de varias sentencias · transaccion(async x => ...) · cerrar()
 * - sqlite:   desarrollo local y pruebas (node:sqlite, incluido en Node).
 * - postgres: producción en Vercel con Neon (paquete pg).
 * - pglite:   Postgres real en memoria, para probar el dialecto Postgres sin servidor.
 */
"use strict";

const aPostgres = sql => { let i = 0; return sql.replace(/\?/g, () => "$" + (++i)); };
const numeros = fila => {
  const r = {};
  for (const k of Object.keys(fila)) r[k] = typeof fila[k] === "bigint" ? Number(fila[k]) : fila[k];
  return r;
};
/* Cola de exclusión: las transacciones se ejecutan de a una sobre una conexión única. */
function crearCola() {
  let cola = Promise.resolve();
  return fn => { const r = cola.then(() => fn()); cola = r.catch(() => {}); return r; };
}

function sqlite(ruta) {
  const { DatabaseSync } = require("node:sqlite");
  if (ruta !== ":memory:") require("node:fs").mkdirSync(require("node:path").dirname(ruta), { recursive: true });
  const db = new DatabaseSync(ruta);
  db.exec("PRAGMA foreign_keys = ON");
  if (ruta !== ":memory:") db.exec("PRAGMA journal_mode = WAL");
  const x = {
    consulta: async (sql, p = []) => db.prepare(sql).all(...p).map(numeros),
    ejecutar: async sql => { db.exec(sql); }
  };
  const exclusivo = crearCola();
  return Object.assign({ dialecto: "sqlite" }, x, {
    transaccion: fn => exclusivo(async () => {
      db.exec("BEGIN IMMEDIATE");
      try { const r = await fn(x); db.exec("COMMIT"); return r; } catch (e) { db.exec("ROLLBACK"); throw e; }
    }),
    cerrar: async () => db.close()
  });
}

/* Bloqueo global de escritura en Postgres: serializa las transacciones (stock, numeración de facturas)
 * aunque lleguen a la vez desde varias instancias de la función en Vercel. */
const BLOQUEO = "SELECT pg_advisory_xact_lock(4242)";

function postgres(url) {
  const { Pool, types } = require("pg");
  types.setTypeParser(20, v => (v === null ? null : Number(v))); // BIGINT → número de JavaScript
  const pool = new Pool({ connectionString: url, max: 5, idleTimeoutMillis: 10000, connectionTimeoutMillis: 10000 });
  pool.on("error", () => { /* conexión inactiva cerrada por el servidor: el pool la reemplaza */ });
  const sobre = c => ({
    consulta: async (sql, p = []) => (await c.query(aPostgres(sql), p)).rows.map(numeros),
    ejecutar: async sql => { await c.query(sql); }
  });
  return Object.assign({ dialecto: "postgres" }, sobre(pool), {
    transaccion: async fn => {
      const c = await pool.connect();
      try {
        await c.query("BEGIN"); await c.query(BLOQUEO);
        const r = await fn(sobre(c));
        await c.query("COMMIT");
        return r;
      } catch (e) { await c.query("ROLLBACK").catch(() => {}); throw e; } finally { c.release(); }
    },
    cerrar: () => pool.end()
  });
}

function pglite(instancia) {
  const x = {
    consulta: async (sql, p = []) => (await instancia.query(aPostgres(sql), p)).rows.map(numeros),
    ejecutar: async sql => { await instancia.exec(sql); }
  };
  const exclusivo = crearCola();
  return Object.assign({ dialecto: "postgres" }, x, {
    transaccion: fn => exclusivo(async () => {
      await instancia.exec("BEGIN"); await instancia.query(BLOQUEO);
      try { const r = await fn(x); await instancia.exec("COMMIT"); return r; } catch (e) { await instancia.exec("ROLLBACK"); throw e; }
    }),
    cerrar: () => instancia.close()
  });
}

module.exports = { sqlite, postgres, pglite, aPostgres };
