# Dinamic OS

> **Versión del prototipo:** `Alpha 26.2712.1043` · Primera aplicación incluida: **SISTEMA**.
>
> Escritorio multi-aplicaciones tipo macOS, instalable como PWA, con backend y frontend separados en dos módulos independientes, persistencia real en SQL Server y soporte de HTTP/HTTPS en local.

Dinamic OS es un prototipo funcional de plataforma de escritorio:

- **Backend** (`backend/`): API REST con Express 5 y SQL Server (`mssql`). Escucha por defecto en el **puerto 3000**.
- **Frontend** (`frontend/`): escritorio en HTML, CSS y JavaScript vanilla (sin bundler ni framework), PWA instalable y su propio servidor estático. Escucha por defecto en el **puerto 8080**.
- Los dos módulos se comunican por HTTP/HTTPS mediante CORS. El frontend descubre la URL de la API en `/config.js`, que genera su servidor en cada petición.

## Esquema de versión

Las versiones siguen el formato **`Alpha YY.DDMM.HHMM`**:

| Parte | Significado | Ejemplo (`Alpha 26.2712.1043`) |
| --- | --- | --- |
| `YY` | Año con dos dígitos | `26` → 2026 |
| `DDMM` | Día y mes con dos dígitos cada uno | `2712` → 27 de diciembre |
| `HHMM` | Hora y minuto en formato de 24 h | `1043` → 10:43 |

- La fuente de verdad es el archivo `VERSION` en la raíz del repositorio. El backend y el frontend lo leen al arrancar (`backend/src/version.js`, `frontend/server/version.js`).
- `npm run version` genera una versión nueva con la fecha y hora local actuales y la sincroniza en `VERSION`, los tres `package.json`, `package-lock.json` y el nombre de la caché del service worker (`frontend/public/sw.js`).
- Los `package.json` son privados y usan la misma cadena de versión; npm acepta este valor en proyectos privados.
- La versión se muestra en la pantalla de arranque de logs, en `GET /`, en `/api/health`, en `/api/bootstrap` (`system.version`), en `/config.js` y en **SISTEMA › Acerca de**.

## Requisitos

- **Node.js ≥ 20** (probado con Node 26) y npm (workspaces).
- **SQL Server** accesible. En este entorno ya existe el contenedor `DINAMIC` (`azure-sql-edge`) en `127.0.0.1:1433`; no hace falta levantar nada más.
- Para una instalación desde cero: Docker y `docker-compose.yml` incluido (`npm run db:up`).
- Navegador Chromium/Chrome para la PWA; Electron es opcional para la ventana nativa.

## Estructura de la solución

```text
D27/
├─ backend/                        Módulo backend (API + SQL Server)
│  ├─ src/
│  │  ├─ index.js                  Arranque HTTP/HTTPS, reintentos de BD y cierre ordenado
│  │  ├─ app.js                    createApp() + startServer() (Express, CORS, rutas, errores)
│  │  ├─ config.js                 Configuración y lectura de backend/.env
│  │  ├─ db.js                     Pool de SQL Server, bootstrap del esquema y reconexión
│  │  ├─ defaults.js               Contrato de preferencias y ajustes de apps
│  │  ├─ validation.js             Validación de PATCH (422 VALIDATION_ERROR)
│  │  ├─ repository.js             Consultas y escrituras en SQL Server
│  │  ├─ errors.js                 HttpError
│  │  ├─ tls.js                    CA local + certificado de servidor firmado (HTTPS)
│  │  ├─ certs.js                  Script `npm run certs`
│  │  └─ version.js                Lectura de VERSION y formato Alpha YY.DDMM.HHMM
│  ├─ sql/schema.sql               Esquema idempotente (bloques separados por GO)
│  ├─ tests/
│  │  ├─ api.test.js               Pruebas de integración de la API contra SQL Server
│  │  └─ tls.test.js               Pruebas de CA/certificado y servidor HTTPS
│  ├─ certs/                       Certificado y clave del backend (ignorados por git)
│  ├─ .env.example
│  └─ package.json                 @dinamic-os/backend
│
├─ frontend/                       Módulo frontend (escritorio + PWA + servidor estático)
│  ├─ public/                      Se sirve tal cual, sin compilación
│  │  ├─ index.html
│  │  ├─ manifest.webmanifest
│  │  ├─ sw.js                     Service worker (precaché del shell)
│  │  ├─ css/                      base.css, shell.css, windows.css, system.css
│  │  ├─ js/
│  │  │  ├─ main.js                Arranque, salud, reinicio y atajos globales
│  │  │  ├─ apps/index.js          Registro de aplicaciones
│  │  │  ├─ apps/system/index.js   Aplicación SISTEMA
│  │  │  └─ core/                  api, store, preferences, windowManager, dock,
│  │  │                            launchpad, menubar, dialogs, pwa, toast, icons, events, utils, constants
│  │  └─ assets/                   Iconos y fondos generados localmente
│  ├─ server/
│  │  ├─ index.js                  createApp() + startServer() del frontend (/config.js, CSP, estáticos)
│  │  ├─ config.js                 Configuración y lectura de frontend/.env
│  │  ├─ tls.js / certs.js         CA local + certificado del frontend (HTTPS)
│  │  └─ version.js                Lectura de VERSION
│  ├─ tests/server.test.js         Pruebas de estáticos, PWA, config.js, CSP y HTTPS
│  ├─ certs/                       Certificado y clave del frontend (ignorados por git)
│  ├─ .env.example
│  └─ package.json                 @dinamic-os/frontend
│
├─ certs/                          CA local compartida por ambos módulos (ignorada por git)
├─ scripts/
│  ├─ start-all.mjs                Lanzador raíz: backend + frontend a la vez
│  ├─ version.mjs                  Genera y sincroniza la versión Alpha YY.DDMM.HHMM
│  ├─ generate-assets.mjs          Genera iconos PNG/SVG y fondos JPEG con Sharp
│  ├─ trust-ca.mjs                 Confía en certs/ca.crt (macOS; instrucciones en otros SO)
│  └─ assets/wallpapers/           SVG de origen de los fondos
├─ electron/main.cjs               Proceso principal de Electron (arranca ambos módulos)
├─ VERSION                         Versión de producto (fuente de verdad)
├─ docker-compose.yml              SQL Server para instalaciones nuevas
├─ package.json                    Workspaces backend + frontend y scripts raíz
└─ README.md
```

Cada módulo tiene su propio `package.json`, sus dependencias, su `.env.example`, su carpeta `certs/` y sus pruebas. El único código compartido en tiempo de ejecución es el contrato de datos (documentado en `backend/src/defaults.js` y replicado en el frontend por la API) y el archivo `VERSION`.

## Puesta en marcha

```bash
# 1. Dependencias (instala también los workspaces backend y frontend)
npm install

# 2. Configuración local
cp backend/.env.example backend/.env     # en este entorno backend/.env ya existe
cp frontend/.env.example frontend/.env   # opcional: los valores por defecto ya sirven

# 3. SQL Server (solo si NO existe ya el contenedor DINAMIC en 127.0.0.1:1433)
npm run db:up

# 4. Arrancar backend (:3000) y frontend (:8080) a la vez
npm start
```

- Escritorio: **http://localhost:8080** (o `http://127.0.0.1:8080`).
- API: **http://localhost:3000/api/health**.
- `npm start -- --https` (o `npm run start:https`) arranca ambos con HTTPS. Ver [HTTPS en local](#https-en-local).
- También puedes arrancarlos por separado: `npm run backend` y `npm run frontend` (o `npm start -w backend`, `npm start -w frontend`).

> **Contenedor SQL Server:** el `docker-compose.yml` crea un contenedor llamado `dinamic-os-sqlserver`. En este entorno ya hay un contenedor `DINAMIC` (`azure-sql-edge`) escuchando en `127.0.0.1:1433`; no ejecutes `npm run db:up` si vas a usar ese. Los scripts de base de datos usan `backend/.env` como archivo de entorno (`docker compose --env-file backend/.env`). La contraseña de ejemplo es `DinamicOS!2025`; cámbiala en `.env` si tu instancia usa otra.

### Puertos y URLs por defecto

| Servicio | Módulo | Puerto | URL local | Variable |
| --- | --- | --- | --- | --- |
| API REST | `backend/` | **3000** | `http://localhost:3000/api` | `PORT` en `backend/.env` |
| Escritorio + PWA | `frontend/` | **8080** | `http://localhost:8080` | `PORT` en `frontend/.env` |
| SQL Server | contenedor | 1433 | `127.0.0.1:1433` | `DB_PORT` en `backend/.env` |

El frontend construye la URL de la API en su servidor (`GET /config.js`): usa `API_URL` si está definida o, si no, `<protocolo>://<host de la petición>:<BACKEND_PORT>/api`. Así funciona igual entrando por `localhost`, `127.0.0.1` o una IP de la red local, y con HTTP o HTTPS.

## Variables de entorno

Ningún `.env` se versiona (`.gitignore` ignora `.env`, `backend/.env` y `frontend/.env`). Los `.env.example` usan la contraseña de ejemplo `DinamicOS!2025`.

### `backend/.env`

| Variable | Por defecto | Descripción |
| --- | --- | --- |
| `PORT` | `3000` | Puerto de la API. |
| `HOST` | `127.0.0.1` | Interfaz de escucha (`0.0.0.0` para exponer en la red local). |
| `NODE_ENV` | `development` | Entorno. |
| `HTTPS` | `false` | `true` para servir la API por HTTPS. |
| `TLS_CERT` / `TLS_KEY` | `certs/server.crt` / `certs/server.key` | Certificado y clave del backend (relativos a `backend/`). |
| `TLS_CA_CERT` / `TLS_CA_KEY` | `../certs/ca.crt` / `../certs/ca.key` | CA local compartida (relativa a `backend/`). |
| `FRONTEND_URL` | `http://localhost:8080` (o `https://` si `HTTPS=true`) | URL del frontend; solo informativa (logs y `GET /`). |
| `CORS_ORIGINS` | `http://localhost:8080,http://127.0.0.1:8080,https://localhost:8080,https://127.0.0.1:8080` | Orígenes permitidos, separados por comas. |
| `CORS_ALLOW_LOCALHOST` | `true` | Acepta cualquier puerto de `localhost`, `127.0.0.1` y `::1` (HTTP o HTTPS). |
| `DB_SERVER` | `127.0.0.1` | Servidor SQL Server. |
| `DB_PORT` | `1433` | Puerto de SQL Server. |
| `DB_NAME` | `DinamicOS` | Base de datos (se crea si no existe). |
| `DB_USER` | `sa` | Usuario. |
| `DB_PASSWORD` | `DinamicOS!2025` | Contraseña. |
| `DB_ENCRYPT` | `false` | Cifrado de la conexión a SQL Server. |
| `DB_TRUST_SERVER_CERTIFICATE` | `true` | Confía en el certificado del servidor SQL. |
| `DB_CONNECT_TIMEOUT_MS` | `12000` | Tiempo de conexión. |

### `frontend/.env`

| Variable | Por defecto | Descripción |
| --- | --- | --- |
| `PORT` | `8080` | Puerto del servidor del escritorio. |
| `HOST` | `127.0.0.1` | Interfaz de escucha. |
| `NODE_ENV` | `development` | Entorno. |
| `HTTPS` | `false` | `true` para servir el escritorio por HTTPS. |
| `TLS_CERT` / `TLS_KEY` | `certs/server.crt` / `certs/server.key` | Certificado y clave del frontend (relativos a `frontend/`). |
| `TLS_CA_CERT` / `TLS_CA_KEY` | `../certs/ca.crt` / `../certs/ca.key` | CA local compartida. |
| `BACKEND_PORT` | `3000` | Puerto del backend usado para derivar `apiBase` en `/config.js`. |
| `API_URL` | *(vacío)* | URL fija de la API (p. ej. `https://api.ejemplo.com/api`). Tiene prioridad sobre `BACKEND_PORT`. |

Ejemplo para acceder desde otro dispositivo de la red local (con `HOST=0.0.0.0` en ambos módulos): añade el origen a `CORS_ORIGINS`, por ejemplo `http://192.168.1.20:8080`, y pon `BACKEND_PORT=3000` en `frontend/.env`. La PWA y el service worker requieren HTTPS (o `localhost`) en ese caso.

## HTTPS en local

La plataforma admite HTTPS tanto en el backend como en el frontend, incluso en desarrollo local:

```bash
# Arranca backend (:3000) y frontend (:8080) con HTTPS
npm run start:https

# Equivalente en desarrollo con recarga de servidores
npm run dev:https
```

También se puede activar de forma permanente con `HTTPS=true` en `backend/.env` y `frontend/.env` (o pasando `HTTPS=true` como variable de entorno a ambos procesos).

### Certificados locales

Al arrancar con HTTPS, cada módulo llama a `ensureCertificates()` y genera automáticamente lo que falte:

```text
certs/ca.crt, certs/ca.key                   CA local de Dinamic OS (compartida)
backend/certs/server.crt, server.key         Certificado del backend firmado por la CA
frontend/certs/server.crt, server.key        Certificado del frontend firmado por la CA
```

- La CA y los certificados son válidos para `localhost`, `127.0.0.1` y `::1`, con `serverAuth` y algoritmo SHA-256.
- Todo el material de claves está ignorado por git (`certs/*`, `backend/certs/*` y `frontend/certs/*`, salvo `.gitkeep`).
- `npm run certs` fuerza la regeneración de la CA y de ambos certificados. Si faltaba solo un certificado, se reutiliza la CA existente; si un certificado no está firmado por la CA actual, se regenera.
- `npm run certs:trust` añade `certs/ca.crt` al llavero de inicio de sesión en macOS (`security add-trusted-cert`, puede pedir la contraseña). En Windows y Linux imprime los comandos equivalentes.

### Aceptar el certificado y la PWA

Mientras la CA no sea de confianza, el navegador mostrará un aviso en `https://localhost:8080` y en `https://localhost:3000`. Puedes continuar (Avanzado → Continuar) para usar la interfaz, pero **Chrome no registra el service worker en orígenes con errores de certificado**. Para que la PWA y el modo sin conexión funcionen por HTTPS en local:

```bash
npm run certs          # (opcional) regenera CA + certificados
npm run certs:trust    # macOS: confía en certs/ca.crt (pide contraseña)
# Cierra y vuelve a abrir el navegador; entra en https://localhost:8080
```

Con la CA confiada, ambos orígenes son válidos y la PWA se instala y funciona sin conexión igual que en HTTP.

Notas:

- El frontend enruta las llamadas del navegador directamente al backend por CORS. Por eso el frontend y el backend deben usar el **mismo protocolo**: si el frontend es HTTPS, el backend también debe serlo (si no, el navegador bloquea las peticiones por contenido mixto). `npm run start:https` activa ambos.
- En un despliegue real, usa certificados emitidos por una CA pública o corporativa con `TLS_CERT`, `TLS_KEY` (y `TLS_CA_CERT`/`TLS_CA_KEY` si aplica), o coloca un proxy inverso delante. No uses la CA local autogenerada en producción.
- El servidor de Electron usa HTTP local en `127.0.0.1` en puertos efímeros para evitar avisos de certificado dentro de la app.

## Scripts

| Script | Qué hace |
| --- | --- |
| `npm start` | Arranca backend (`:3000`) y frontend (`:8080`) por HTTP con `scripts/start-all.mjs`. |
| `npm run start:https` | Igual, con `HTTPS=true` en ambos procesos (certificados locales automáticos). |
| `npm run dev` | Como `start`, con `node --watch` en ambos servidores. |
| `npm run dev:https` | `dev` + HTTPS. |
| `npm run backend` | Solo backend (`npm start -w backend`). |
| `npm run frontend` | Solo frontend (`npm start -w frontend`). |
| `npm run certs` | Regenera la CA local y los certificados de backend y frontend. |
| `npm run certs:trust` | Confía en la CA local en macOS (en otros SO muestra instrucciones). |
| `npm run db:up` | Levanta SQL Server con Docker Compose usando `backend/.env`. |
| `npm run db:down` | Detiene el contenedor de Docker Compose. |
| `npm run version` | Genera `VERSION`, `package.json`, `package-lock.json` y la caché de `sw.js` con `Alpha YY.DDMM.HHMM`. |
| `npm run assets` | Regenera iconos SVG/PNG y fondos JPEG en `frontend/public/assets/` con Sharp. |
| `npm test` | Ejecuta las pruebas del backend y después las del frontend. |
| `npm run desktop:install` | Instala Electron como dependencia de desarrollo (no incluido por defecto). |
| `npm run desktop` | Abre Dinamic OS en una ventana nativa de Electron. |

## El escritorio

- **Fondo de pantalla** con 5 paisajes abstractos generados localmente (Sonoma, Amanecer, Bosque, Océano, Grafito) y transición suave al cambiarlos.
- **Barra de menús**: menú de marca (Acerca de, Preferencias, Instalar, atajos…), menú de la app activa, Archivo, Ventana, Ayuda, estado de SQL Server (abre Acerca de Sistema), Centro de control y reloj en vivo.
- **Dock**: accesos a Aplicaciones (Launchpad), apps fijadas y Papelera; tamaño pequeño/mediano/grande, posición inferior/izquierda/derecha, ampliación al pasar el cursor y ocultado automático.
- **Launchpad**: buscador y cuadrícula de apps activas; se abre desde el Dock o con `Alt+L` y se cierra con `Esc`.
- **Papelera**: utilidad del shell; muestra la notificación «La Papelera está vacía».
- **Ventanas**: arrastrar desde la barra de título, redimensionar desde 8 tiradores, minimizar, maximizar/restaurar (luz verde) y cerrar (luz roja); foco y orden Z; tamaño/posición recordados por app en `localStorage` si `rememberWindow` está activo; se maximizan automáticamente en pantallas pequeñas (< 720 × 480). Las ventanas se limitan al área de trabajo (debajo de la barra de menús y sin tapar el Dock).
- **Centro de control**: apariencia, toggles de Dock/efectos/reloj, cambio rápido de fondo y acceso a los ajustes de SISTEMA.
- **Notificaciones** (toasts) con título, mensaje, icono, cierre y acción opcional (p. ej. «Actualizar» cuando hay una versión nueva de la PWA).
- **Atajos** con `Alt`/`⌥` + código de tecla (independientes de la distribución del teclado):

| Atajo | Acción |
| --- | --- |
| `Alt + ,` | Abrir/enfocar SISTEMA |
| `Alt + L` | Abrir/cerrar Launchpad |
| `Alt + W` | Cerrar la ventana activa |
| `Alt + M` | Minimizar la ventana activa |
| `Alt + N` | Nueva ventana de la app activa (si `allowMultiple`) |
| `Alt + Q` | Cerrar todas las ventanas |

## SISTEMA

Primera aplicación de la plataforma. Todos los cambios se guardan **automáticamente** en SQL Server (no hay botón «Guardar»): la interfaz se actualiza de forma optimista y, si el servidor falla, se revierte el valor y se muestra un aviso.

Secciones:

1. **General**: perfil (nombre de usuario, 1–40 caracteres), formato de reloj (24 h y segundos) y «Reiniciar escritorio» (cierra las ventanas y reabre las apps con `autoStart`).
2. **Apariencia**: modo Automático/Claro/Oscuro, color de acento (6 opciones), fondo de pantalla (5 opciones), reducir transparencia y reducir movimiento.
3. **Escritorio y Dock**: posición del Dock (inferior/izquierda/derecha), tamaño (pequeño/mediano/grande), ampliación al pasar el cursor, ocultar automáticamente y vista previa del reloj.
4. **Aplicaciones**: lista de apps instaladas y, para la seleccionada, ajustes de funcionamiento (activa, mostrar en el Dock, inicio automático, siempre por encima, recordar ventana, permitir varias ventanas, tamaño predeterminado, notificaciones, notificación de prueba y restaurar valores de fábrica). En `sistema`, `enabled` y `pinnedToDock` están protegidos: la interfaz los muestra bloqueados y el backend rechaza cambiarlos con `422 VALIDATION_ERROR`.
5. **Acerca de**: versión `Alpha YY.DDMM.HHMM`, entorno (Node.js, SQL Server, conexión, PWA), instalación de la PWA, búsqueda de actualizaciones (comprueba el service worker) y acciones de soporte.

La app mantiene la barra lateral fija y se adapta a móvil (≤ 740 px de ancho del contenedor): la navegación pasa a una barra superior horizontal y las ventanas se maximizan automáticamente.

## PWA

- **Manifest** (`frontend/public/manifest.webmanifest`): nombre, idioma `es`, `display: standalone`, `start_url: /`, iconos 192/512 y maskable, y accesos directos.
- **Service Worker** (`frontend/public/sw.js`):
  - Precaché del shell completo: **42 recursos** (HTML, CSS, JS, iconos, fondos, manifest y `/config.js`).
  - Navegaciones: red primero, con caída a `index.html` en caché.
  - Recursos estáticos: caché primero.
  - `/config.js`: red primero, con copia en caché y respuesta derivada de emergencia.
  - La API (`/api/…` del backend, en otro origen) nunca se cachea; los datos offline salen de la caché de bootstrap en `localStorage` (`dinamic.os.bootstrap.v1`).
  - Caché: `dinamic-os-alpha-YY.DDMM.HHMM-shell` (el nombre se actualiza con `npm run version`).
  - Cuando hay una versión nueva del service worker, la app avisa con la notificación «Nueva versión disponible» y un botón «Actualizar» que activa el worker nuevo y recarga.
- **Instalación**: botón en SISTEMA › Acerca de o menú de marca; usa el diálogo nativo (`beforeinstallprompt`) y, si no está disponible, muestra una ayuda con instrucciones.
- **Sin conexión**: si el escritorio se cargó antes, una recarga sin red funciona desde el service worker; los datos salen de `localStorage`. Los cambios intentados sin red se revierten con el aviso «Sin conexión con el servidor. El cambio no se guardó.». Al volver la red, la app consulta `/api/health` cada 12 s, resincroniza todo con SQL Server y muestra «De nuevo en línea». Si la base de datos está caída (HTTP 503), **no** se usa la caché: se informa del error real.

> **Importante al modificar el frontend**: si cambias cualquier archivo incluido en `PRECACHE` o en `frontend/public/js`, ejecuta `npm run version` (regenera la versión y el nombre de la caché en `sw.js`) antes de probar. El navegador detectará el worker nuevo y ofrecerá actualizar; si no, fuerza recarga o borra la caché del sitio. Para cambios solo de servidor (`backend/` o `frontend/server/`) no hace falta.

## Arquitectura

### Flujo de una petición

```text
Navegador (PWA)
  │  GET https://localhost:8080/            → frontend/server (estáticos + CSP + /config.js)
  │  GET https://localhost:8080/config.js   → { apiBase: "https://localhost:3000/api", version }
  │  fetch(apiBase + "/bootstrap")          → CORS → backend/src (API) → SQL Server
  ▼
Service Worker (mismo origen :8080)         → cachea solo recursos del frontend; ignora /api y otro origen
```

### Backend (`backend/src`)

- `createApp()` monta Express 5 con `express.json({ limit: '32kb' })`, cabeceras de seguridad y CSP de API (`default-src 'none'; frame-ancestors 'none'`).
- CORS: si hay cabecera `Origin`, se valida contra `CORS_ORIGINS` y `CORS_ALLOW_LOCALHOST`; si no está permitido responde `403 CORS_FORBIDDEN`. Responde `OPTIONS` con `204` y cabeceras `Access-Control-Allow-*`. Sin `Origin` (curl, salud interna) no añade cabeceras CORS.
- `startServer({ port, host, https, silent, tls, cors, frontendUrl })` crea un servidor HTTP u HTTPS (con `ensureCertificates`) y devuelve `{ app, server, port, host, url, protocol, https, version }`. Con `port: 0` el sistema asigna un puerto libre (lo usan las pruebas y Electron).
- `GET /api/health` responde siempre `200` con `ok: true|false` según SQL Server; el resto de rutas de datos dependen de la base de datos.
- Si SQL Server no está disponible al arrancar, el servidor sigue escuchando, `/api/bootstrap` y las rutas de datos responden `503`, y un temporizador reintenta la conexión cada 5 s (también `GET /api/health` dispara un intento en segundo plano). Al conectar, el bootstrap crea la base `DinamicOS` si no existe y ejecuta `backend/sql/schema.sql` (idempotente, bloques separados por `GO`).
- El backend **no sirve el escritorio**: cualquier ruta que no sea de la API (incluida `/index.html`) responde `404` JSON indicando que el escritorio lo sirve el módulo frontend.
- Errores consistentes en JSON: `{ "error": { "code", "message", "details" } }` → `400 INVALID_JSON`, `404 NOT_FOUND`, `413 PAYLOAD_TOO_LARGE`, `422 VALIDATION_ERROR`, `503 DATABASE_UNAVAILABLE`, `500 INTERNAL_ERROR`.

#### API REST

| Método y ruta | Descripción |
| --- | --- |
| `GET /` | Información del servicio backend (`service`, `name`, `version`, `frontend`, `api`, `health`, estado de BD). |
| `GET /api/health` | Salud del backend y de SQL Server, versión, uptime y datos de la base. |
| `GET /api/bootstrap` | Todo lo necesario para arrancar el escritorio: `preferences`, `apps` y `system`. |
| `GET /api/preferences` | Preferencias globales. |
| `PATCH /api/preferences` | Actualiza una o más preferencias (parcial). Devuelve las preferencias completas. |
| `GET /api/apps` | Lista de aplicaciones instaladas y sus ajustes. |
| `GET /api/apps/:id` | Una aplicación por `id` (`404` si no existe). |
| `PATCH /api/apps/:id` | Actualiza ajustes de funcionamiento de la app. `sistema` protege `enabled` y `pinnedToDock`. |
| `POST /api/apps/:id/reset` | Restaura los ajustes de funcionamiento de la app a los valores de fábrica. |

Ejemplos:

```bash
curl http://localhost:3000/api/health
curl http://localhost:3000/api/bootstrap
curl -X PATCH http://localhost:3000/api/preferences \
  -H 'Content-Type: application/json' -H 'Origin: http://localhost:8080' \
  -d '{"accent":"purple","clock24":false}'
curl -X PATCH http://localhost:3000/api/apps/sistema \
  -H 'Content-Type: application/json' -H 'Origin: http://localhost:8080' \
  -d '{"defaultWidth":1100,"allowMultiple":true}'
```

Preferencias (`backend/src/defaults.js`): `appearance`, `accent`, `wallpaper`, `dockSize`, `dockPosition`, `dockMagnify`, `dockAutoHide`, `reduceMotion`, `reduceTransparency`, `clock24`, `showSeconds`, `userName`. Cualquier clave desconocida, tipo incorrecto o valor fuera de rango devuelve `422 VALIDATION_ERROR` y no altera lo guardado.

### Frontend (`frontend/server` + `frontend/public`)

- `frontend/server/index.js` sirve `public/` con Express 5. Rutas especiales:
  - `GET /config.js` (sin caché): `window.__DINAMIC_CONFIG__ = Object.freeze({ apiBase, version })`. `apiBase` es `API_URL` si está definida o se deriva del host y protocolo de la petición + `BACKEND_PORT`.
  - `GET /manifest.webmanifest` (`application/manifest+json`, `no-cache`).
  - `GET /sw.js` (`text/javascript`, `no-cache, no-store, must-revalidate`, `Service-Worker-Allowed: /`).
  - Estáticos con `Cache-Control: no-cache` para HTML/CSS/JS y `public, max-age=86400` para imágenes/fuentes.
  - Cualquier ruta GET que acepte HTML devuelve `index.html` (enlaces profundos, p. ej. `/?app=sistema&section=apariencia`); el resto de rutas desconocidas devuelve `404` JSON. El frontend no expone `/api/…`.
- Cabeceras de seguridad y **CSP** por petición: `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' <origen de la API>; worker-src 'self'; manifest-src 'self'; media-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'`. El origen de la API se añade a `connect-src` para permitir la comunicación con el backend en otro puerto/origen.
- `index.html` carga `<script src="/config.js"></script>` antes del módulo `/js/main.js`.

Módulos del cliente (`frontend/public/js/core/`):

| Módulo | Responsabilidad |
| --- | --- |
| `api.js` | Cliente HTTP: usa `API_BASE` de `window.__DINAMIC_CONFIG__` (o deriva `<protocolo>://<host>:3000/api` como respaldo), `fetch` con JSON, timeout de 20 s, `credentials: 'omit'`, errores `ApiError` con `status`, `code` y `isNetworkError`. |
| `store.js` | Estado global de la sesión; bootstrap online o desde caché solo ante error de red; mutaciones optimistas con tokens por clave, rollback y emisión de eventos; caché en `localStorage`. |
| `preferences.js` | Aplica preferencias al DOM (`data-theme`, `data-accent`, fondos, Dock) y escucha eventos. |
| `windowManager.js` | Ventanas: geometría, arrastre/redimensionado con pointer capture, foco, maximizar, minimizar, cerrar, persistencia de límites. |
| `dock.js` | Dock dinámico según apps fijadas y preferencias; tooltips, indicador de app en ejecución y revelado con autoocultado. |
| `launchpad.js` | Launchpad con búsqueda, navegación por teclado y apertura de apps. |
| `menubar.js` | Menús desplegables, reloj, estado de BD y Centro de control. |
| `dialogs.js` | Modales de confirmación/ayuda y modal genérico con foco gestionado. |
| `pwa.js` | Registro del service worker, detección de actualización, instalación y comprobación manual. |
| `toast.js` | Notificaciones no bloqueantes con acción opcional. |
| `icons.js` | Iconos SVG internos (sin fuentes ni CDN externos). |
| `events.js`, `utils.js`, `constants.js` | Bus de eventos, utilidades (`escapeHtml`, `iconUrl`, atajos) y constantes de UI. |

La aplicación SISTEMA vive en `frontend/public/js/apps/system/index.js` y se registra en `frontend/public/js/apps/index.js` mediante el registro de aplicaciones (`appRegistry.js`). El registro define `id`, metadatos, `mount`, `unmount` y `iconUrl`; las ventanas se crean con `wm.openApp(id, opciones)`.

### Versión

- `backend/src/version.js` y `frontend/server/version.js` leen `<raíz>/VERSION`, validan el patrón `^Alpha \d{2}\.\d{4}\.\d{4}$` y, si el archivo falta o no es válido, calculan la versión con la fecha actual para no romper el arranque.
- `formatVersion(fecha)` documenta el orden `YY.DDMM.HHMM` (día antes que mes) y está cubierto por pruebas.
- `scripts/version.mjs` actualiza `VERSION`, `package.json` (raíz, backend, frontend), `package-lock.json` y `const VERSION` de `frontend/public/sw.js`. La caché usa el nombre `dinamic-os-alpha-YY.DDMM.HHMM-shell`.

## Cómo añadir una aplicación

1. **Interfaz**: crea `frontend/public/js/apps/calculadora/index.js` exportando el módulo de la app. Sigue el patrón de `system/index.js`: un objeto con `mount(ctx)` / `unmount(ctx)` y los estilos en `frontend/public/css/`.
2. **Registro**: importa y registra la app en `frontend/public/js/apps/index.js`.
3. **Backend**: inserta su fila en `backend/sql/schema.sql` (o directamente en SQL Server) con `id`, `name`, `description`, `icon`, `version`, y los valores de funcionamiento. El repositorio ya trata cualquier fila de `dbo.apps` de forma genérica. Si la app necesita nuevos ajustes de funcionamiento, añádelos en `defaults.js`, `validation.js`, `repository.js` y el esquema.
4. **Recursos**: añade su icono (idealmente SVG) en `frontend/public/assets/icons/` y, si lo generas, en `scripts/generate-assets.mjs`. Los fondos e iconos existentes se generan con `npm run assets`.
5. **PWA**: añade el archivo JS, el CSS, el icono y cualquier recurso nuevo a `PRECACHE` en `frontend/public/sw.js`.
6. **Versión y pruebas**: ejecuta `npm run version` (cambia la versión y la caché) y `npm test`. Añade pruebas en `backend/tests/api.test.js` si la app incorpora reglas propias.

No hace falta tocar el shell, el Dock ni el Window Manager: la app aparece automáticamente en SISTEMA › Aplicaciones, en el Launchpad y en el Dock (si está fijada).

## Pruebas

```bash
npm test
```

Ejecuta, en este orden:

- **Backend** (`backend/tests/*.test.js`): 30 pruebas en 5 suites (`api.test.js` y `tls.test.js`). `api.test.js` arranca el servidor real en un puerto libre contra SQL Server, restablece las preferencias y SISTEMA a fábrica antes y después, y valida salud/bootstrap, versión Alpha, cabeceras y CSP de API, CORS (permitido, preflight, `403` y ausencia de `Origin`), preferencias (incluidos recortes, rangos, tipos, JSON inválido y no alterar lo guardado ante un PATCH inválido), aplicaciones (protección de `sistema`, rangos, reset, `404`) y las rutas de servicio. `tls.test.js` valida la generación de la CA local, la firma del certificado del servidor, la reutilización/renovación y un servidor HTTPS real. Requiere SQL Server disponible.
- **Frontend** (`frontend/tests/server.test.js`): 13 pruebas en 4 suites, sin base de datos. Arranca el servidor del frontend en puertos libres y valida el escritorio (`/`, `/index.html`, `/config.js` antes del módulo), cabeceras y CSP con el origen de la API, estáticos y caché, rutas SPA y `404`, `/config.js` derivado del host/puerto/`API_URL`, manifest, service worker, versión de caché Alpha, que los 42 recursos precacheados existen, y un servidor HTTPS real con certificado autofirmado.

Notas:

- El test del backend modifica la base de datos y restaura los valores de fábrica al empezar y al terminar.
- Los certificados generados por los tests van a directorios temporales; no tocan `certs/`.
- Para pruebas E2E manuales con Playwright/Chrome: arranca `npm start`, abre `http://127.0.0.1:8080` (la API está en `http://127.0.0.1:3000`) y comprueba arranque, SISTEMA, ventanas, Dock, Launchpad, menús, Centro de control, PWA/offline y móvil; para HTTPS arranca `npm run start:https` y confía en la CA local si quieres probar el service worker.

## Electron (escritorio nativo)

`electron/main.cjs` es el proceso principal de Electron. Al arrancar:

1. Importa dinámicamente los módulos ESM `backend/src/app.js`, `backend/src/db.js` y `frontend/server/index.js`.
2. Levanta el **backend** en `127.0.0.1` con un puerto libre (`port: 0`) y HTTP local, y después el **frontend** en otro puerto libre con `apiUrl` apuntando a ese backend.
3. Reintenta la conexión con SQL Server cada 5 s si no está disponible.
4. Abre una `BrowserWindow` de 1440 × 900 (mínimo 960 × 600) con `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, sin `webview`, navegación restringida al origen local, enlaces externos en el navegador del sistema y sin atajos de recarga en producción.
5. Al cerrarse la última ventana o recibir `before-quit`, cierra ambos servidores y el pool de SQL Server.

Uso:

```bash
npm run desktop:install   # una sola vez: instala electron como devDependency
npm run desktop
```

El binario de Electron no viene instalado en el repositorio; la integración está preparada y verificada sintácticamente, pero no empaquetada. Para una app de escritorio distribuible quedaría pendiente añadir `electron-builder`/Forge, incluir `backend/`, `frontend/`, `VERSION`, `certs/` y `node_modules` de producción en el paquete, y decidir cómo se aprovisiona SQL Server en el equipo del usuario.

## Solución de problemas

| Síntoma | Causa probable y solución |
| --- | --- |
| `EADDRINUSE` en 3000 u 8080 | Otro proceso ocupa el puerto. Ciérralo o cambia `PORT` en `backend/.env` / `frontend/.env`. Si cambias el del backend, ajusta `BACKEND_PORT` en `frontend/.env`. |
| La página carga pero no hay datos y la consola muestra `CORS_FORBIDDEN` o error de CORS | El origen del frontend no está permitido: usa `http://localhost:8080`, `http://127.0.0.1:8080` (o su versión HTTPS), o añade tu origen exacto a `CORS_ORIGINS` en `backend/.env` y reinicia el backend. |
| El frontend abre por HTTPS pero las peticiones fallan por contenido mixto | El backend está en HTTP. Activa `HTTPS=true` en ambos (o `npm run start:https`); el navegador bloquea `fetch` de una página HTTPS a una API HTTP. |
| Aviso de certificado en HTTPS local | Es esperado con la CA local sin confiar. Usa `npm run certs:trust` (macOS) y reinicia el navegador, o continúa manualmente para ver la interfaz. |
| HTTPS funciona pero la PWA no se instala / el service worker no se registra | Chrome no registra service workers en orígenes con errores de certificado. Confía en `certs/ca.crt` (`npm run certs:trust`), reinicia el navegador y vuelve a entrar. En HTTP local (`http://localhost:8080`) el service worker sí funciona porque `localhost` es contexto seguro. |
| SQL Server no disponible (`503 DATABASE_UNAVAILABLE`) | Comprueba el contenedor (`docker ps`), que `DB_SERVER`, `DB_PORT`, `DB_USER` y `DB_PASSWORD` en `backend/.env` sean correctos y que el puerto 1433 esté accesible. El backend reintenta cada 5 s; no hace falta reiniciarlo. |
| El escritorio no arranca sin conexión | Solo funciona si se cargó antes con red (para tener el service worker y la caché de bootstrap). Si la base de datos está caída (503), la app no usa la caché y muestra el error. |
| Cambié archivos del frontend y el navegador muestra la versión antigua | El service worker sirve la caché anterior. Ejecuta `npm run version` para cambiar la versión y el nombre de la caché de `sw.js`; acepta la notificación «Nueva versión disponible» o recarga forzando. |
| `npm run version` no cambia la versión | Es normal si se ejecuta dos veces en el mismo minuto: el formato tiene resolución de minuto (`HHMM`). |
| Regeneré los certificados y vuelve el aviso | `npm run certs` crea una CA nueva; vuelve a ejecutar `npm run certs:trust` y reinicia el navegador. |
| El contenedor `DINAMIC` ya existe y `npm run db:up` no arranca | No ejecutes `db:up`: ya tienes SQL Server en `127.0.0.1:1433`. `docker-compose.yml` es para instalaciones nuevas (contenedor `dinamic-os-sqlserver`). |
| `npm run desktop` falla con «Electron no encontrado» | Ejecuta antes `npm run desktop:install`. |

## Notas y límites del prototipo

- No hay autenticación ni multiusuario: las preferencias son globales y las apps se siembran en SQL Server.
- Los certificados locales son autofirmados (CA propia) y sirven para desarrollo/pruebas; en producción usa certificados de confianza pública o corporativa.
- El backend no sirve el frontend y el frontend no sirve la API: son dos servidores y dos módulos independientes que se comunican por CORS.
- No se usan fuentes externas, CDNs ni frameworks de UI; todos los iconos, fondos y estilos son locales.
- La integración con Electron está preparada pero no empaquetada; el binario de Electron no se incluye.
- Los archivos `.env` y el material de claves (`certs/`, `backend/certs/`, `frontend/certs/`) nunca deben commitearse.

---

**Dinamic OS `Alpha 26.2712.1043`** — escritorio, API, PWA y persistencia listos para crecer.
