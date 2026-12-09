# Backlog priorizado y trazabilidad — Gessler Track

Prioridad MoSCoW: **Debe** (Must), **Debería** (Should), **Podría** (Could).
Estado al 09/12/2026, verificado contra el repositorio.

| ID | Épica | Historia de usuario | Prioridad | Estado | Código | Casos de prueba |
|----|-------|---------------------|-----------|--------|--------|-----------------|
| HU-01 | Clientes | Como gestor de Gessler, quiero registrar y consultar los datos de un cliente para no depender de archivos dispersos | Debe | Hecha | `validarProyecto`, `crearProyecto` | CP-01 a CP-05 |
| HU-02 | Proyectos | Como gestor, quiero crear un proyecto web asociado a un cliente y ver su estado para saber qué está en curso | Debe | Hecha | `crearProyecto`, `cambiarEstado`, `validarEstado` | CP-01, CP-06, CP-07 |
| HU-03 | Pagos | Como gestor, quiero registrar anticipos y abonos y ver el saldo pendiente para controlar el flujo de caja | Debe | Hecha | `registrarPago`, `validarPago`, `saldo` | CP-08 a CP-12 |
| HU-04 | Entregables | Como desarrollador, quiero ver la fecha de entrega y el responsable de cada proyecto para controlar los plazos | Debe | Parcial: fecha, alerta de vencimiento y responsable; falta registrar entregables individuales | `proximoAVencer`, `diasRestantes` | CP-13, CP-14 |
| HU-05 | Acceso | Como administrador, quiero que cada rol vea solo lo que le corresponde para proteger la información | Debe | Hecha: login con servidor, 4 roles y permisos validados en cada petición | `PERMISOS`, `puede`, `servidor.js`, `autenticacion.js` | CP-17 a CP-19, CP-23, CP-34 a CP-37 |
| HU-06 | Seguimiento | Como gestor, quiero un tablero con proyectos por estado para tomar decisiones rápidas | Debería | Hecha | `indicadores`, `filtrar` | CP-15, CP-16 |
| HU-07 | Seguridad | Como gestor, quiero que el texto ingresado no pueda ejecutar código en la página para proteger a los usuarios | Debe | Hecha | `escapar` | CP-20 |
| HU-08 | Persistencia | Como gestor, quiero que los cambios se conserven al cerrar el navegador para no perder información | Debería | Hecha: Postgres en producción (Neon) y SQLite en local, con transacciones | `repositorio.js` | CP-21, CP-22 |
| HU-09 | Vista cliente | Como cliente, quiero consultar el estado, la entrega, mis pagos y mis facturas sin poder modificarlos | Debería | Hecha: con usuario propio, solo ve sus datos | `vMis()` en `app.js`, `vistaProyecto` | CP-17, CP-37, CP-40 |
| HU-10 | Reportes | Como gerente, quiero un resumen por cliente y por mes para evaluar la operación | Podría | Pendiente | — | — |
| HU-11 | Usuarios | Como administrador, quiero crear, editar y desactivar usuarios y que cada uno cambie su contraseña para controlar quién entra | Debe | Hecha | `validarUsuario`, `validarClave`, `crearUsuario`, `actualizarUsuario` | CP-24, CP-41, CP-42 |
| HU-12 | Inventario | Como gestor, quiero registrar productos y servicios con entradas, salidas y ajustes de stock y alertas de stock bajo para no quedarme sin existencias | Debe | Hecha | `validarProducto`, `validarMovimiento`, `stockTras`, `indicadoresInventario` | CP-25 a CP-28, CP-38 |
| HU-13 | Facturas | Como gestor, quiero emitir, imprimir y anular facturas que descuenten el inventario para cobrar a los clientes | Debe | Hecha (factura imprimible; la factura electrónica DIAN requiere un proveedor tecnológico) | `calcularFactura`, `validarFactura`, `pesosEnLetras`, `crearFactura`, `anularFactura` | CP-29 a CP-33, CP-39, CP-40 |
| HU-14 | Asistente | Como usuario, quiero preguntarle a un asistente con IA gratuita por mis proyectos, inventario y facturas para obtener respuestas rápidas | Debería | Hecha (requiere clave gratuita de Gemini, Groq u OpenRouter) | `chatbot.js` | CP-43, CP-44 |
| HU-15 | Seguridad | Como administrador, quiero que el servidor resista ataques comunes (fuerza bruta, CSRF, lectura de archivos internos) | Debe | Hecha | `crearLimitador`, `servidor.js` | CP-36, CP-45 |

## Resumen

- Historias planeadas: 15
- Hechas: 13 · Parciales: 1 (HU-04) · Pendientes: 1 (HU-10)
- Casos de prueba: 58 ejecutados, 58 aprobados (`npm test`; los de lógica también en `tests/index.html`)

## Trazabilidad con el repositorio

| Funcionalidad | Rama | Pull request |
|---------------|------|--------------|
| Estructura de carpetas, ramas y nomenclatura | `feature/GESTR-estructura` | integrada en `develop` |
| Arquitectura en tres capas y corrección de defectos | `feature/GESTR-capas` | #1 |
| Control de acceso por roles | `feature/GESTR-acceso` | #2 |
| Casos de prueba | `feature/GESTR-pruebas` | #3 |
| Documentación, diagrama e informe técnico | `feature/GESTR-documentacion` | #4 |
| Login, roles, inventario, facturación y asistente IA | `feature/GESTR-plataforma` | pendiente |
