# GesslerTrack
GesslerTrack es una herramienta de gestion para la empresa Gessler, unicamente trabajando Nestor Benitez con Claude.

Sistema web para el seguimiento de proyectos, pagos y entregas de Gessler, con control de inventario, facturación imprimible, usuarios por rol y asistente con IA.

- **Repositorio:** https://github.com/NestorBenitez0297/GesslerTrack
- **Avance por funcionalidad:** [pull requests](https://github.com/NestorBenitez0297/GesslerTrack/pulls?q=is%3Apr) · [ramas](https://github.com/NestorBenitez0297/GesslerTrack/branches) · [historial de `develop`](https://github.com/NestorBenitez0297/GesslerTrack/commits/develop)

## Funcionalidades
- **Inicio de sesión** con contraseñas cifradas (scrypt), sesión en cookie HttpOnly de 8 horas y bloqueo de 5 minutos tras 5 intentos fallidos.
- **Tipos de usuario** (el servidor valida el permiso en cada petición):

  | Rol | Puede |
  |-----|-------|
  | Administrador | Todo, más gestionar usuarios y los datos de la empresa |
  | Gestor | Proyectos, pagos, inventario, emitir y anular facturas |
  | Desarrollador | Ver proyectos (sin montos), cambiar estados y consultar inventario |
  | Cliente | Ver sus proyectos, sus pagos y sus facturas |

- **Proyectos y pagos:** tablero con indicadores, filtros, estados con bitácora y abonos.
- **Inventario:** productos (con stock) y servicios, entradas, salidas y ajustes con historial, alertas de stock bajo y valor del inventario.
- **Facturas:** numeración consecutiva (`FV-000001`), IVA 0/5/19 %, valor en letras y descuento automático del stock. La anulación devuelve las unidades al inventario. Se imprimen o se guardan como PDF desde el navegador. *No es factura electrónica DIAN.*
- **Asistente con IA gratuita:** responde preguntas sobre los datos que el rol del usuario puede ver (Gemini, Groq u OpenRouter, todos con plan gratuito).

## Instalación y uso
Requisito: [Node.js](https://nodejs.org) 22.13 o superior. No hay dependencias que instalar: la base de datos usa el módulo SQLite incluido en Node.

```
cp .env.example .env      # en Windows: copy .env.example .env
npm start                 # abre http://localhost:3000
```

La primera vez se crea `datos/gessler.db` con datos de demostración y estos usuarios, todos con la contraseña `CLAVE_INICIAL` del `.env` (por defecto `Gessler2026`):

| Usuario | Rol |
|---------|-----|
| `admin` | Administrador |
| `gestor` | Gestor |
| `desarrollador` | Desarrollador |
| `sonrisa` | Cliente (Clínica Dental Sonrisa) |

> Cambia las contraseñas desde **Mi cuenta** antes de usar la aplicación con datos reales, y completa el NIT y los datos de la empresa en **Empresa**.

### Activar el asistente (gratis)
1. Crea una clave gratuita en [Google AI Studio](https://aistudio.google.com/apikey). Otra opción es [Groq](https://console.groq.com/keys) u [OpenRouter](https://openrouter.ai/keys).
2. En `.env` pon `CHAT_API_KEY=<tu clave>` y, si no usas Gemini, `CHAT_PROVEEDOR=groq` u `openrouter`.
3. Reinicia con `npm start`. Si el proveedor retira un modelo, cambia `CHAT_MODELO`.

La clave queda solo en el servidor. Al modelo se le envía únicamente la información que el usuario tiene permiso de ver.

### Publicar en un servidor
Ejecútalo detrás de HTTPS (por ejemplo, Nginx o Caddy como proxy inverso) y define `COOKIE_SEGURA=1`. Respalda el archivo `datos/gessler.db`.

## Pruebas
- `npm test`: 45 casos, que son los de lógica (CP-01 a CP-33) y los de integración de servidor y base de datos (CP-21, CP-22 y CP-34 a CP-45).
- `tests/index.html` (con el servidor en marcha: http://localhost:3000/tests/index.html) muestra los casos de lógica en el navegador.

## Estructura del proyecto

```
GesslerTrack/
├── index.html                       # Aplicación (login, proyectos, inventario, facturas, usuarios)
├── factura.html                     # Factura imprimible
├── package.json · .env.example
├── src/
│   ├── presentacion/                # Capa de presentación (navegador)
│   │   ├── css/styles.css · factura.css
│   │   └── js/app.js · api.js · factura.js
│   ├── logica/reglas.js             # Capa de lógica: reglas puras compartidas por navegador y servidor
│   ├── persistencia/repositorio.js  # Capa de persistencia: SQLite (node:sqlite)
│   └── servidor/                    # API HTTP, autenticación y chatbot
│       ├── servidor.js · autenticacion.js · chatbot.js
├── tests/                           # pruebas.js (lógica), logica.test.js, servidor.test.js
├── datos/                           # Base de datos (se crea al iniciar; no se versiona)
├── docs/                            # Informe técnico, backlog y figuras
└── .githooks/commit-msg             # Validación de nomenclatura de commits
```

![Arquitectura](docs/img/arquitectura.svg)

## Documentación
- [Informe técnico - Proyecto Gessler](docs/Informe-tecnico-Proyecto-Gessler.md) ([PDF](docs/Informe%20t%C3%A9cnico%20-%20Proyecto%20Gessler.pdf) · [DOCX](docs/Informe-tecnico-Proyecto-Gessler.docx))
- [Backlog y trazabilidad](docs/backlog.md)
- [Guía de contribución: ramas y commits](CONTRIBUTING.md)
