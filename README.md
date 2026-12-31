# Dinamic OS

> **Versión del prototipo:** `Alpha 26.1231.1130` · Aplicaciones incluidas: **SISTEMA**, **Charlas**, **Noticias** y **Tareas**.
>
> Escritorio multi-aplicaciones tipo macOS, instalable como PWA, con backend y frontend separados en dos módulos independientes, persistencia real en SQL Server, **plataforma multiempresa con acceso autenticado**, usuarios y accesos guardados en base de datos, y soporte de HTTP/HTTPS en local.

Dinamic OS es un prototipo funcional de plataforma de escritorio:

- **Backend** (`backend/`): API REST con Express 5 y SQL Server (`mssql`). Escucha por defecto en el **puerto 3000**.
- **Frontend** (`frontend/`): escritorio en HTML, CSS y JavaScript vanilla (sin bundler ni framework), PWA instalable y su propio servidor estático. Escucha por defecto en el **puerto 8080**.
- Los dos módulos se comunican por HTTP/HTTPS mediante CORS. El frontend descubre la URL de la API en `/config.js`, que genera su servidor en cada petición.
- **Multiempresa**: cada empresa registrada tiene sus propios usuarios y datos aislados. Al registrar una empresa se crea automáticamente su cuenta administradora con todos los accesos permitidos.

## Esquema de versión

Las versiones siguen el formato **`Alpha YY.MMDD.HHSS`**:

| Parte | Significado | Ejemplo (`Alpha 26.1231.1130`) |
| --- | --- | --- |
| `YY` | Año con dos dígitos | `26` → 2026 |
| `MMDD` | Mes y día con dos dígitos cada uno | `1230` → 30 de diciembre |
| `HHSS` | Hora (formato 24 h) y segundos | `1130` → 11 h y 30 s |

- La fuente de verdad es el archivo `VERSION` en la raíz del repositorio. El backend y el frontend lo leen al arrancar (`backend/src/version.js`, `frontend/server/version.js`).
- `npm run version` genera una versión nueva con la fecha y hora local actuales y la sincroniza en `VERSION`, los tres `package.json`, `package-lock.json` y el nombre de la caché del service worker (`frontend/public/sw.js`).
- Los `package.json` son privados y usan la misma cadena de versión; npm acepta este valor en proyectos privados.
- La versión se muestra en la pantalla de acceso, en `GET /`, en `/api/health`, en `/api/bootstrap` (`system.version`), en `/config.js` y en **SISTEMA › Acerca de**.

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
│  │  ├─ defaults.js               Contrato de preferencias, ajustes de apps y catálogo inicial de accesos
│  │  ├─ validation.js             Validación de preferencias, apps, usuarios, empresas y claves (422)
│  │  ├─ repository.js             Consultas y escrituras de preferencias y apps en SQL Server
│  │  ├─ users.js                  Repositorio de usuarios, accesos y sesiones (scrypt + tokens opacos)
│  │  ├─ companies.js              Repositorio de empresas y alta transaccional con su administrador
│  │  ├─ permissions.js            Catálogo de accesos persistido en dbo.permissions
│  │  ├─ charlas.js                Reglas de conversaciones, mensajes e imágenes de Charlas
│  │  ├─ noticias.js               Publicaciones de la administración y aviso automático por Charlas
│  │  ├─ tareas.js                 Lista personal de tareas por usuario (crear, listar y concluir)
│  │  ├─ security.js               Hash scrypt de claves y tokens de sesión
│  │  ├─ errors.js                 HttpError
│  │  ├─ tls.js                    CA local + certificado de servidor firmado (HTTPS)
│  │  ├─ certs.js                  Script `npm run certs`
│  │  └─ version.js                Lectura de VERSION y formato Alpha YY.MMDD.HHSS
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
│  │  ├─ css/                      base.css, shell.css, windows.css, system.css, charlas.css, noticias.css, tareas.css
│  │  ├─ js/
│  │  │  ├─ main.js                Arranque, salud, reinicio y atajos globales
│  │  │  ├─ apps/index.js          Registro de aplicaciones
│  │  │  ├─ apps/system/index.js   Aplicación SISTEMA
│  │  │  ├─ apps/system/admin.js   Vistas y diálogos de Empresas, Usuarios y accesos, y clave
│  │  │  ├─ apps/charlas/index.js  Aplicación Charlas (mensajería interna)
│  │  │  ├─ apps/noticias/index.js Aplicación Noticias (publicaciones de la administración)
│  │  │  ├─ apps/tareas/index.js   Aplicación Tareas (lista personal de tareas pendientes)
│  │  │  └─ core/                  api, store, login, preferences, windowManager, dock,
│  │  │                            launchpad, menubar, dialogs, pwa, toast, icons, events, utils,
│  │  │                            constants, charlas (monitor de mensajes sin leer y de hoy),
│  │  │                            tareas (monitor de pendientes), tasksWidget (widget «Tareas
│  │  │                            de hoy») y charlasWidget (widget «Charlas de hoy»)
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
│  ├─ version.mjs                  Genera y sincroniza la versión Alpha YY.MMDD.HHSS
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

## Acceso, empresas y usuarios

La plataforma es **multiempresa** y toda la API (salvo salud y autenticación) exige una sesión iniciada. La gestión de empresas, usuarios y accesos vive en la aplicación **SISTEMA**.

### Cuenta administradora de plataforma

- En una base de datos sin usuarios, el backend crea automáticamente la cuenta administradora de plataforma: usuario **`admin`**, clave **`DinamicOS!2025`** (constante `DEFAULT_ADMIN` en `backend/src/defaults.js`).
- Es la única cuenta con `companyId = null` y `isPlatformAdmin = true`. Puede registrar empresas, gestionar cualquier usuario y ver todas las empresas.
- **Cambia la clave inicial** en cuanto empieces a usar la plataforma: entra en SISTEMA › General › **Cambiar clave…**.
- Si la cuenta se desactiva, se le retira el rol de administrador o se elimina, la API impide dejar la plataforma o una empresa sin ninguna persona administradora activa.

### Registro de empresas

Disponible en **SISTEMA › Empresas** solo para la administración de plataforma. El formulario captura:

| Dato | Obligatorio | Notas |
| --- | --- | --- |
| Nombre | Sí | Hasta 160 caracteres. |
| Referencia | Sí | Única; 2–40 caracteres (`A-Z`, `0-9`, `.`, `_`, `-`); se guarda en mayúsculas. |
| Identificación fiscal | Sí | Única; hasta 40 caracteres; se guarda en mayúsculas (NIF, CIF, VAT o equivalente). |
| Dirección, país, región (estado), poblado (ciudad) | No | Datos de ubicación; región y poblado se añadieron al esquema con migración idempotente. |
| Dirección web | No | Se valida como URL `http`/`https` y se normaliza con `https://` si no se indica esquema. |
| Teléfono, correo electrónico | No | Datos de comunicación; se validan formato y normalizan. |
| Información general | No | Hasta 1000 caracteres. |

Al guardar la empresa se crea **en la misma transacción** su cuenta administradora inicial (`is_admin = 1`, `active = 1`, perteneciente a la empresa) con **todos los accesos activos del catálogo**. El formulario pide usuario, nombre visible, clave del administrador y su repetición (deben coincidir); todos los campos de clave incorporan un botón de ojo para mostrar u ocultar el valor. Si la creación del administrador falla (por ejemplo, usuario duplicado), la empresa no se guarda.

### Usuarios y accesos

- **SISTEMA › Usuarios y accesos** lista los usuarios del ámbito de la cuenta: la administración de plataforma ve todas las empresas y elige empresa al crear usuarios; un administrador de empresa solo ve y gestiona los usuarios de su propia empresa.
- Se pueden crear, editar (usuario, nombre visible, correo electrónico, teléfono, clave opcional con repetición, rol de administrador, cuenta activa y accesos) y eliminar usuarios. Desactivar una cuenta o cambiar su clave cierra sus sesiones abiertas.
- Los campos **correo electrónico** y **teléfono** del usuario son opcionales, se validan y normalizan (el correo en minúsculas) y se muestran en la tarjeta del usuario. Al crear o cambiar la clave hay que repetirla; los campos de clave llevan botón de ojo para mostrar u ocultar el valor.
- **Catálogo de accesos en base de datos**: la lista asignable vive en `dbo.permissions` y se siembra desde `defaults.js` la primera vez. Las APIs leen siempre esa tabla. Accesos iniciales: `sistema.access`, `sistema.preferences`, `sistema.apps` y `sistema.users` (los permisos `sistema.*` implican `sistema.access`).
- Los administradores tienen siempre todos los accesos activos del catálogo; al resto se les asigna uno a uno. Un gestor no administrador solo puede conceder accesos que él mismo tiene y no puede crear administradores.
- Cada usuario pertenece a una empresa y no puede cambiarse de empresa después de crearlo. Los datos, preferencias globales y apps se comparten en la base, pero la gestión de usuarios queda aislada por empresa.
- Rutas: `POST /api/auth/login` devuelve un token opaco (válido 12 h, guardado como hash en `dbo.user_sessions`); el cliente lo envía en `Authorization: Bearer <token>` y lo conserva en `localStorage` (`dinamic.os.session.v1`). Sin token o con sesión caducada la API responde `401` y el escritorio vuelve a la pantalla de acceso.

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
| `npm run version` | Genera `VERSION`, `package.json`, `package-lock.json` y la caché de `sw.js` con `Alpha YY.MMDD.HHSS` (acepta una versión concreta: `npm run version -- "Alpha 26.1231.1130"`). |
| `npm run assets` | Regenera iconos SVG/PNG y fondos JPEG en `frontend/public/assets/` con Sharp. |
| `npm test` | Ejecuta las pruebas del backend y después las del frontend. |
| `npm run desktop:install` | Instala Electron como dependencia de desarrollo (no incluido por defecto). |
| `npm run desktop` | Abre Dinamic OS en una ventana nativa de Electron. |

## El escritorio

- **Fondo de pantalla** con 5 paisajes abstractos generados localmente (Sonoma, Amanecer, Bosque, Océano, Grafito) y transición suave al cambiarlos.
- **Barra de menús**: menú de marca (Acerca de, Preferencias, Instalar, atajos…), menú de la app activa, Archivo, Ventana, Ayuda, estado de SQL Server (abre Acerca de Sistema), Centro de control y reloj en vivo.
- **Dock**: accesos a Aplicaciones (Launchpad) y apps fijadas, en el orden **Charlas → Noticias → Tareas → Sistema** (según el orden de `dbo.apps`); tamaño pequeño/mediano/grande, posición inferior/izquierda/derecha, ampliación al pasar el cursor (apagada por defecto; se activa desde SISTEMA o el Centro de control) y ocultado automático. Cada app puede mostrar un **indicador** con el número de elementos pendientes (p. ej. los mensajes sin leer de Charlas). Las apps no accesibles para la cuenta (como SISTEMA sin `sistema.access`) no se muestran en el Dock.
- **Launchpad**: buscador y cuadrícula de apps activas; se abre desde el Dock o con `Alt+L` y se cierra con `Esc`.
- **Ventanas**: arrastrar desde la barra de título, redimensionar desde 8 tiradores, minimizar, maximizar/restaurar (luz verde) y cerrar (luz roja); foco y orden Z; tamaño/posición recordados por app en `localStorage` si `rememberWindow` está activo; se maximizan automáticamente en pantallas pequeñas (< 720 × 480). Las ventanas se limitan al área de trabajo (debajo de la barra de menús, sin tapar el Dock). Los widgets «Tareas de hoy» y «Charlas de hoy» quedan en una capa inferior a las ventanas: pueden verse cuando no hay ventanas encima y, al maximizar o poner ventanas en mosaico, éstas aprovechan todo el ancho de la pantalla.
- **Opacidad por foco**: la ventana activa se muestra al 100 % y las ventanas en segundo plano se atenúan (78 % de opacidad) para destacar la que está en uso, con una transición suave.
- **Mosaico de ventanas**: desde **Ventana** se puede enviar la ventana activa al **mosaico a la izquierda** o **a la derecha**, o ponerla **lado a lado con otra ventana** (la activa y la visible más reciente ocupan las dos mitades del área útil). También se encaja arrastrando la ventana al borde izquierdo o derecho, con una vista previa de la mitad; si otra ventana ya ocupaba esa mitad, se intercambian. Las mitades se recalculan al redimensionar la ventana del navegador y una ventana en mosaico puede maximizarse y volver a su mitad al restaurarse.
- **Widget «Tareas de hoy»**: panel fijo en el lado derecho del escritorio, por debajo de la capa de ventanas (las ventanas pueden cubrirlo y usarlo como fondo al ocupar todo el ancho en mosaico), con las tareas pendientes con fecha de hoy del usuario (título, descripción y contador), botones **Nueva tarea** y **Abrir** y casilla para concluir directamente cada tarea. Solo se muestra cuando hay tareas pendientes para hoy (o un error con reintento): al quedarse sin tareas se cierra y desaparece, y vuelve a aparecer en cuanto se crea una. Se alimenta del mismo monitor global que la esfera roja del Dock (`core/tareas.js`), por lo que se actualiza al instante y comparte los datos sin sondeos adicionales; la app Tareas refresca su lista cuando el widget concluye una tarea.
- **Widget «Charlas de hoy»**: panel en la misma columna derecha (se apila encima o debajo del de Tareas y ambos se reparten la altura cuando coexisten), también por debajo de la capa de ventanas. Muestra los mensajes del día del usuario (enviados y recibidos, del más reciente al más antiguo) con remitente o destino, hora, texto o indicador de imagen y contador; al pulsar un mensaje abre esa conversación en Charlas, y ofrece **Actualizar** y **Abrir**. Se oculta cuando no hay mensajes hoy y se alimenta del monitor global de Charlas (`core/charlas.js`), que consulta `/api/charlas/today` con los límites del día local.
- **Centro de control**: cuenta con sesión, botón **Cerrar sesión**, apariencia, toggles de Dock/efectos/reloj, cambio rápido de fondo y acceso a los ajustes de SISTEMA (los controles de apariencia se bloquean si la cuenta no tiene `sistema.preferences`).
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

Primera aplicación de la plataforma. Todos los cambios de preferencias y apps se guardan **automáticamente** en SQL Server (no hay botón «Guardar»): la interfaz se actualiza de forma optimista y, si el servidor falla, se revierte el valor y se muestra un aviso. Las secciones y acciones se muestran solo si la cuenta tiene el acceso correspondiente.

Secciones:

1. **General**: datos de la cuenta con sesión (nombre, usuario, empresa, rol), **Cambiar clave…** (exige la clave actual y cierra las demás sesiones), **Cerrar sesión**, formato de reloj (24 h y segundos) y **Reiniciar escritorio** (cierra las ventanas y reabre solo las apps con `autoStart` activado; por defecto ninguna).
2. **Apariencia** (`sistema.preferences`): modo Automático/Claro/Oscuro, color de acento (6 opciones), fondo de pantalla (5 opciones), reducir transparencia y reducir movimiento.
3. **Escritorio y Dock** (`sistema.preferences`): posición del Dock (inferior/izquierda/derecha), tamaño (pequeño/mediano/grande), ampliación al pasar el cursor (apagada de fábrica), ocultar automáticamente y vista previa del reloj.
4. **Empresas** (solo administración de plataforma): listado de empresas registradas con datos de ubicación, comunicación, identificación fiscal, información general y recuento de usuarios; botón **Registrar empresa** con el formulario completo y la cuenta administradora inicial.
5. **Usuarios y accesos** (`sistema.users`): resumen de usuarios, listado con rol, estado, empresa, accesos y último acceso; botones para crear, editar y eliminar usuarios (con selección de empresa si eres administración de plataforma, rol de administrador, cuenta activa y lista de accesos leída de `dbo.permissions`); catálogo de accesos disponibles al final.
6. **Aplicaciones** (`sistema.apps`): lista de apps instaladas y, para la seleccionada, ajustes de funcionamiento (activa, mostrar en el Dock, inicio automático, siempre por encima, recordar ventana, permitir varias ventanas, tamaño predeterminado, notificaciones, notificación de prueba y restaurar valores de fábrica). De fábrica **ninguna aplicación** tiene activado el inicio automático (`autoStart: false` en SISTEMA, Charlas, Noticias y Tareas): al iniciar la plataforma se muestra el escritorio vacío y cada app se abre cuando la persona usuaria lo decide. En `sistema`, `enabled` y `pinnedToDock` están protegidos: la interfaz los muestra bloqueados y el backend rechaza cambiarlos con `422 VALIDATION_ERROR`.
7. **Acerca de**: versión `Alpha YY.MMDD.HHSS`, entorno (Node.js, SQL Server, conexión, PWA), instalación de la PWA, búsqueda de actualizaciones (comprueba el service worker) y acciones de soporte.

La app mantiene la barra lateral fija y se adapta a móvil (≤ 740 px de ancho del contenedor): la navegación pasa a una barra superior horizontal y las ventanas se maximizan automáticamente.

## Charlas

**Charlas** es la aplicación de mensajería interna del escritorio: conversaciones 1 a 1 entre las personas de la plataforma, sin bloqueos, sin borrado de mensajes y sin permisos especiales (puede abrirla cualquier usuario autenticado, porque la app `charlas` no exige permiso en `APP_ACCESS_PERMISSIONS`).

### Con quién puedes hablar

| Quién envía | Con quién puede conversar |
| --- | --- |
| Usuario de una empresa | Los demás usuarios **activos de su misma empresa** y la **administración de plataforma**. |
| Administración de plataforma | **Todos los usuarios activos de todas las empresas** y los demás administradores de plataforma. |
| Cualquiera | Nunca usuarios de **otra empresa** distinta de la suya. |

- Quien no es administrador ve a la administración de plataforma marcada con la etiqueta **Plataforma**.
- Las cuentas **desactivadas** siguen en la lista con la etiqueta «Cuenta desactivada» y en modo solo lectura (historial visible, sin posibilidad de enviar).
- Las cuentas **eliminadas** desaparecen del listado, pero sus mensajes se conservan con el nombre congelado en el momento del envío («Nombre · Cuenta eliminada»), siempre legibles.
- **No hay bloqueo ni borrado**: la API no publica rutas de DELETE ni de bloqueo (responden `404`).

### La aplicación

- **Dock**: el indicador rojo de Charlas muestra el total de mensajes sin leer (sondeo cada 8 s) y se limpia al leer la conversación. Una ventana enfocada y visible marca como leídos automáticamente.
- **Notificaciones**: cada mensaje nuevo lanza una notificación no bloqueante con el nombre del remitente, el texto (o «Ha enviado una imagen») y un botón **Abrir** que lleva directo a la conversación.
- **Lista de conversaciones**: buscador por nombre, indicador de no leídos por persona, última actividad y etiquetas de plataforma/empresa.
- **Hilo de mensajes**: burbujas propias (derecha) y ajenas (hora y estado «Enviado»/«Leído»), fechas agrupadas, carga incremental con «Cargar mensajes anteriores» y **borrador por conversación**.
- **Imágenes**: adjunto desde el selector o arrastrando y soltando, vista previa antes de enviar y visor a pantalla completa (se cierra con `Esc`). Límite de **2 MB** por imagen en JPEG, PNG, GIF o WebP.
- **Móvil**: por debajo de 560 px de ancho, la lista y el hilo ocupan la ventana por separado con botón **Volver**.
- Envío con **Intro** (Shift+Enter añade salto de línea) y desplazamiento automático a los mensajes nuevos.

### API de Charlas

| Método y ruta | Descripción |
| --- | --- |
| `GET /api/charlas/conversations` | Conversaciones del usuario con `unreadCount`, `lastMessage` y `canSend`. Requiere sesión. |
| `GET /api/charlas/unread` | `totalUnread` y detalle por remitente para el indicador del Dock. Requiere sesión. |
| `GET /api/charlas/today?from=&to=` | Mensajes del día del usuario (enviados y recibidos, más recientes primero) con remitente/destino, texto, indicador de imagen y total, para el widget «Charlas de hoy». `from`/`to` son los límites ISO del día local; si se omiten se usa el día UTC. Requiere sesión. |
| `GET /api/charlas/messages/:userId?afterId=` | Mensajes de la conversación en orden ascendente (paginación con `afterId`). Requiere sesión. |
| `POST /api/charlas/messages` | Envía `{ recipientId, body?, image? }`; devuelve `201`. `body` ≤ 2000 caracteres, `image` en base64 ≤ 2 MB. |
| `POST /api/charlas/messages/:userId/read` | Marca como leídos los mensajes recibidos de esa persona. |
| `GET /api/charlas/messages/:id/image` | Descarga el adjunto de un mensaje; solo los participantes pueden verlo. |

Límites del servidor (se envían en `limits` para que la interfaz los muestre): `maxBodyLength` 2000, `maxImageBytes` 2 097 152 (2 MB) y `imageMimeTypes` JPEG/PNG/GIF/WebP. El tipo se valida por **bytes mágicos**, no por la extensión del archivo.

### Persistencia y monitor

- Tabla `dbo.charlas_messages`: `sender_id`, `recipient_id`, nombres copiados (`sender_name`, `recipient_name`), `body` (≤ 2000), `image_data` (`varbinary(max)`, opcional), `image_mime`, `image_name`, `created_at`, `read_at`. Índices `IX_charlas_pair` e `IX_charlas_unread`.
- La fila de la aplicación se siembra en `dbo.apps` (`id = 'charlas'`, ventana 980 × 660, notificaciones activas) y puede ocultarse o fijarse desde **SISTEMA › Aplicaciones**.
- `frontend/public/js/core/charlas.js` sondea `/api/charlas/unread` mientras hay sesión (lo arranca y detiene `main.js`) y sincroniza el indicador del Dock; la ventana sondea su propio hilo cada 7 s solo mientras está abierta.

## Noticias

**Noticias** es la aplicación de publicaciones oficiales de la plataforma: **solo la administración de plataforma** (`isPlatformAdmin`, cuenta sin empresa) puede publicar; el resto de usuarios tiene una vista de **solo lectura** con todas las noticias visibles. Cualquier usuario autenticado puede abrirla (la app `noticias` no exige permiso en `APP_ACCESS_PERMISSIONS`).

### La aplicación

- **Compositor (solo administración de plataforma)**: título obligatorio (≤ 140 caracteres), mensaje (≤ 4000 caracteres, o imagen si no hay texto) e imagen opcional de hasta **2 MB** en JPEG, PNG, GIF o WebP, con vista previa y opción de quitarla. El aviso de solo lectura se muestra al resto de cuentas.
- **Muro de noticias**: tarjetas con autor, fecha, título, mensaje (respetando saltos de línea) e imagen; la imagen se carga autenticada desde la API y se amplía en un visor que se cierra con `Esc`. El listado se refresca cada 15 s y con el botón **Actualizar**.
- **Aviso automático por Charlas**: al publicar, el backend inserta en la misma transacción un mensaje en Charlas para **cada usuario activo** (de empresas activas), enviado como la administración de plataforma, con el título, un extracto y la indicación de abrir Noticias. La administración no se envía el aviso a sí misma. Las cuentas destinatarias lo ven en su indicador del Dock y reciben la notificación de Charlas.
- **Persistencia**: sin borrado de noticias desde la interfaz.

### API de Noticias

| Método y ruta | Descripción |
| --- | --- |
| `GET /api/noticias` | Lista las noticias (más recientes primero) con `canPublish` según la cuenta y los límites. Requiere sesión. |
| `POST /api/noticias` | Publica `{ title, body?, image? }`; devuelve `201` con `{ news, notified }`. Solo administración de plataforma (`403 FORBIDDEN` para el resto). `body` ≤ 4000 caracteres, `image` en base64 ≤ 2 MB. |
| `GET /api/noticias/:id/image` | Descarga la imagen de una noticia; accesible para cualquier usuario autenticado. |

### Persistencia

- Tabla `dbo.news`: `author_id`, `author_name`, `title` (≤ 140), `body` (≤ 4000), `image_data` (`varbinary(max)`, opcional), `image_mime`, `image_name`, `image_size`, `created_at`. Índice `IX_news_created`.
- La fila de la aplicación se siembra en `dbo.apps` (`id = 'noticias'`, ventana 900 × 680) y puede ocultarse o fijarse desde **SISTEMA › Aplicaciones**.
- `listApps()` ordena las apps para que el Dock muestre **Charlas → Noticias → Tareas → Sistema** (el resto, por nombre).

## Tareas

**Tareas** es la lista personal de tareas pendientes de cada usuario. Cualquier cuenta con sesión puede abrirla (la app `tareas` no exige permiso en `APP_ACCESS_PERMISSIONS`) y cada usuario sólo ve y gestiona sus propias tareas.

### La aplicación

- **Nueva tarea**: nombre obligatorio (≤ 140 caracteres), fecha obligatoria (por defecto el día actual) y descripción opcional (≤ 1000 caracteres). La fecha se muestra en formato local (`30 dic 2026`) con avisos discretos de **Hoy**, **Mañana** o **Vencida** mientras la tarea está pendiente.
- **Lista**: las tareas pendientes se ordenan por fecha ascendente (las más próximas primero) y las **concluidas quedan siempre al final**, bajo un separador «Concluidas», tachadas y con un color tenue que no compite visualmente con lo pendiente.
- **Inicio automático**: por defecto ninguna aplicación arranca automáticamente al iniciar sesión o reiniciar el escritorio (`autoStart: false` en todas, incluida Tareas). Si se desea, Tareas (o cualquier otra app) puede activarse a mano desde **SISTEMA › Aplicaciones**.
- **Indicador del Dock**: igual que los mensajes sin leer de Charlas, la app Tareas muestra una esfera roja con el número de tareas pendientes. Un monitor global (`core/tareas.js`) sondea `/api/tareas/summary` cada 15 s (y al enfocar, volver a la ventana o recuperar conexión), controla las fechas (vencidas y para hoy) para el texto accesible del Dock y se actualiza al instante al crear, concluir o reabrir una tarea.
- **Widget «Tareas de hoy»**: en el lado derecho del escritorio muestra la lista de tareas pendientes con fecha de hoy (con su descripción), el contador del día y accesos para crear una tarea, abrir la app o concluir cada tarea desde la propia casilla. Se oculta automáticamente cuando no hay tareas para hoy (y reaparece al crear la primera); comparte el monitor global con el indicador del Dock y se oculta en pantallas estrechas (≤ 900 px) o bajas (≤ 520 px) para no restar espacio útil.
- **Concluir y reabrir**: la casilla de cada tarea la marca como concluida (registra `completedAt`) o la devuelve a pendiente (limpia `completedAt` y la recoloca según su fecha). La lista se actualiza cada 20 s, al volver a la ventana y con el botón **Actualizar**.
- **Persistencia**: las tareas no se pueden editar ni eliminar desde la interfaz; sólo crear, concluir y reabrir.

### API de Tareas

| Método y ruta | Descripción |
| --- | --- |
| `GET /api/tareas` | Lista las tareas del usuario autenticado (pendientes por fecha y concluidas al final) con `counts`. |
| `GET /api/tareas/summary` | Resumen ligero para el indicador del Dock y el widget: `total`, `pending`, `completed`, `overdue`, `dueToday` y `today` (tareas pendientes con fecha de hoy: `id`, `title`, `description`, `dueDate`). |
| `POST /api/tareas` | Crea una tarea `{ title, description?, dueDate }` (`dueDate` en `AAAA-MM-DD`); devuelve `201` con `{ task }`. |
| `PATCH /api/tareas/:id` | Cambia el estado `{ completed: boolean }`; devuelve `{ task }`. Una tarea ajena o inexistente responde `404`. |

### Persistencia

- Tabla `dbo.tasks`: `user_id` (clave ajena a `dbo.users` con borrado en cascada), `title` (≤ 140), `description` (≤ 1000), `due_date` (`DATE`), `completed`, `completed_at`, `created_at`, `updated_at`. Índice `IX_tasks_user`.
- La fila de la aplicación se siembra en `dbo.apps` (`id = 'tareas'`, ventana 860 × 640) y puede ocultarse o fijarse desde **SISTEMA › Aplicaciones**.

## PWA

- **Manifest** (`frontend/public/manifest.webmanifest`): nombre, idioma `es`, `display: standalone`, `start_url: /`, iconos 192/512 y maskable, y accesos directos.
- **Service Worker** (`frontend/public/sw.js`):
  - Precaché del shell completo: **56 recursos** (HTML, CSS, JS, iconos, fondos, manifest y `/config.js`).
  - Navegaciones: red primero, con caída a `index.html` en caché.
  - Recursos estáticos: caché primero.
  - `/config.js`: red primero, con copia en caché y respuesta derivada de emergencia.
  - La API (`/api/…` del backend, en otro origen) nunca se cachea; los datos offline salen de la caché de bootstrap en `localStorage` (`dinamic.os.bootstrap.v2`, guardada por usuario).
  - Caché: `dinamic-os-alpha-YY.MMDD.HHSS-shell` (el nombre se actualiza con `npm run version`).
  - Cuando hay una versión nueva del service worker, la app avisa con la notificación «Nueva versión disponible» y un botón «Actualizar» que activa el worker nuevo y recarga.
- **Instalación**: botón en SISTEMA › Acerca de o menú de marca; usa el diálogo nativo (`beforeinstallprompt`) y, si no está disponible, muestra una ayuda con instrucciones.
- **Sin conexión**: si el escritorio se cargó antes con una sesión iniciada, una recarga sin red funciona desde el service worker y los datos salen de la caché de bootstrap del usuario. Los cambios intentados sin red se revierten con el aviso «Sin conexión con el servidor. El cambio no se guardó.». Al volver la red, la app consulta `/api/health` cada 12 s, resincroniza todo con SQL Server y muestra «De nuevo en línea». Si la base de datos está caída (HTTP 503) o no hay sesión válida, **no** se usa la caché: se informa del error real o se pide iniciar sesión.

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
- Errores consistentes en JSON: `{ "error": { "code", "message", "details" } }` → `400 INVALID_JSON`, `401 UNAUTHENTICATED` / `INVALID_CREDENTIALS` / `SESSION_EXPIRED`, `403 FORBIDDEN` / `USER_DISABLED` / `COMPANY_DISABLED`, `404 NOT_FOUND`, `409 COMPANY_REFERENCE_TAKEN` / `COMPANY_TAX_ID_TAKEN` / `USERNAME_TAKEN`, `413 PAYLOAD_TOO_LARGE`, `422 VALIDATION_ERROR`, `503 DATABASE_UNAVAILABLE`, `500 INTERNAL_ERROR`.
- Esquema SQL (`backend/sql/schema.sql`): tablas `dbo.companies`, `dbo.permissions`, `dbo.users` (con `company_id`), `dbo.user_permissions`, `dbo.user_sessions`, `dbo.preferences`, `dbo.apps`, `dbo.charlas_messages`, `dbo.news`, `dbo.tasks` y `dbo.schema_migrations` (marcas de migraciones únicas). Las migraciones son idempotentes para bases ya creadas; la migración `20261230-autostart-tareas` (histórica) y después `20261231-autostart-none` dejan todas las apps sin arranque automático en bases existentes (la marca evita volver a imponerlo si luego se activa a mano).
- Seguridad: claves con hash scrypt con sal (`security.js`), tokens de sesión opacos de 32 bytes guardados como hash SHA-256 en `dbo.user_sessions`, caducidad de 12 h (`SESSION_TTL_HOURS`) y limpieza de sesiones caducadas al crear una nueva.

#### API REST

| Método y ruta | Descripción |
| --- | --- |
| `GET /` | Información del servicio backend (`service`, `name`, `version`, `frontend`, `api`, `health`, estado de BD). |
| `GET /api/health` | Salud del backend y de SQL Server, versión, uptime y datos de la base. Público. |
| `POST /api/auth/login` | Inicia sesión (`{ username, password }`); devuelve `token`, `expiresAt` y `user`. Público. |
| `GET /api/auth/session` | Indica si el token enviado sigue siendo válido (`{ authenticated, user?, session? }`). Público. |
| `POST /api/auth/logout` | Revoca el token actual. Público. |
| `GET /api/auth/me` | Usuario y sesión actuales + catálogo de accesos (`permissions`). Requiere sesión. |
| `POST /api/auth/password` | Cambia la clave propia (`{ currentPassword, newPassword }`) y cierra las demás sesiones. |
| `GET /api/bootstrap` | Datos para arrancar el escritorio: `preferences`, `apps` permitidas, `system`, `user`, `permissions`, `appPermissions` y `session`. Requiere sesión. |
| `GET /api/permissions` | Catálogo de accesos activos leído de `dbo.permissions`. Requiere sesión. |
| `GET /api/companies` | Lista de empresas con recuento de usuarios + catálogo de accesos. Solo administración de plataforma. |
| `POST /api/companies` | Registra una empresa (incluye `region`, `website`, etc.) y crea su administrador con todos los accesos (`201`). Solo administración de plataforma. |
| `GET /api/users` | Usuarios del ámbito (todos o solo la empresa propia), `permissions` y `companies` (solo plataforma). Requiere `sistema.users`. |
| `POST /api/users` | Crea un usuario (`username`, `displayName`, `email`, `phone`, `password`, `companyId`, `isAdmin`, `active`, `permissions`). Requiere `sistema.users`. |
| `PATCH /api/users/:id` | Actualiza un usuario (`username`, `displayName`, `email`, `phone`, `password`, rol, estado y accesos; sin cambiar su empresa). Requiere `sistema.users`. |
| `DELETE /api/users/:id` | Elimina un usuario y cierra sus sesiones. Requiere `sistema.users`. |
| `GET /api/preferences` | Preferencias globales. Requiere sesión. |
| `PATCH /api/preferences` | Actualiza una o más preferencias (parcial). Requiere `sistema.preferences`. |
| `GET /api/apps` | Lista de aplicaciones instaladas y sus ajustes. Requiere `sistema.access`. |
| `GET /api/apps/:id` | Una aplicación por `id` (`404` si no existe). Requiere `sistema.access`. |
| `PATCH /api/apps/:id` | Actualiza ajustes de funcionamiento de la app. Requiere `sistema.apps`. `sistema` protege `enabled` y `pinnedToDock`. |
| `POST /api/apps/:id/reset` | Restaura los ajustes de funcionamiento de la app a los valores de fábrica. Requiere `sistema.apps`. |
| `GET /api/charlas/conversations` | Lista de conversaciones del usuario (contactos de su empresa + administración de plataforma) con no leídos y límites. Requiere sesión. |
| `GET /api/charlas/unread` | Resumen de mensajes sin leer (`totalUnread` y detalle por remitente). Requiere sesión. |
| `GET /api/charlas/messages/:userId` | Mensajes de una conversación (ascendentes; `?afterId=` para paginar). Requiere sesión. |
| `POST /api/charlas/messages` | Envía un mensaje (`recipientId`, `body` ≤ 2000 caracteres e/o `image` en base64 ≤ 2 MB). Requiere sesión. `201`. |
| `POST /api/charlas/messages/:userId/read` | Marca como leídos los mensajes recibidos de esa persona. Requiere sesión. |
| `GET /api/charlas/messages/:id/image` | Descarga la imagen adjunta de un mensaje (solo participantes). |
| `GET /api/noticias` | Lista las noticias visibles con `canPublish` y límites. Requiere sesión. |
| `POST /api/noticias` | Publica una noticia (`title`, `body` ≤ 4000 e/`image` en base64 ≤ 2 MB) y envía el aviso automático por Charlas a todos los usuarios activos. Solo administración de plataforma (`201`). |
| `GET /api/noticias/:id/image` | Descarga la imagen de una noticia. Requiere sesión. |
| `GET /api/tareas` | Lista las tareas del usuario autenticado con `counts`. Requiere sesión. |
| `GET /api/charlas/today` | Mensajes del día del usuario para el widget «Charlas de hoy» (`from`/`to` opcionales). Requiere sesión. |
| `GET /api/tareas/summary` | Resumen ligero para el indicador del Dock y el widget (`pending`, `overdue`, `dueToday` y la lista `today`). Requiere sesión. |
| `POST /api/tareas` | Crea una tarea personal (`title`, `description` ≤ 1000, `dueDate` en `AAAA-MM-DD`). Requiere sesión (`201`). |
| `PATCH /api/tareas/:id` | Marca o desmarca una tarea propia como concluida (`{ completed }`). Requiere sesión. |

Ejemplos:

```bash
curl http://localhost:3000/api/health

# Iniciar sesión y guardar el token
TOKEN=$(curl -s http://localhost:3000/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"username":"admin","password":"DinamicOS!2025"}' | node -pe 'JSON.parse(require("fs").readFileSync(0)).token')

curl http://localhost:3000/api/bootstrap -H "Authorization: Bearer $TOKEN"

# Registrar una empresa (crea su administrador con todos los accesos)
curl -X POST http://localhost:3000/api/companies \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"name":"Acme Ibérica","reference":"ACME-01","taxId":"B12345678","email":"hola@acme.test","adminUsername":"admin.acme","adminPassword":"AcmeClave123"}'

# Cambiar una preferencia
curl -X PATCH http://localhost:3000/api/preferences \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"accent":"purple","clock24":false}'
```

Preferencias (`backend/src/defaults.js`): `appearance`, `accent`, `wallpaper`, `dockSize`, `dockPosition`, `dockMagnify` (por defecto `false`; los valores existentes se migran a apagado una sola vez), `dockAutoHide`, `reduceMotion`, `reduceTransparency`, `clock24`, `showSeconds`, `userName`. Cualquier clave desconocida, tipo incorrecto o valor fuera de rango devuelve `422 VALIDATION_ERROR` y no altera lo guardado.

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
| `api.js` | Cliente HTTP: usa `API_BASE` de `window.__DINAMIC_CONFIG__` (o deriva `<protocolo>://<host>:3000/api` como respaldo), `fetch` con JSON, timeout de 20 s, `credentials: 'omit'`, cabecera `Authorization: Bearer`, errores `ApiError` con `status`, `code` y `isNetworkError`, y aviso de sesión caducada ante `401`. Persiste el token en `localStorage` (`dinamic.os.session.v1`). |
| `store.js` | Estado global de la sesión (usuario, permisos, apps, preferencias); `hasPermission()` y `canAccessApp()`; bootstrap online o desde caché por usuario solo ante error de red; mutaciones optimistas con tokens por clave, rollback y emisión de eventos; caché en `localStorage` (`dinamic.os.bootstrap.v2`). |
| `login.js` | Pantalla de acceso: formulario, mostrar/ocultar clave, estados de carga y avisos. |
| `preferences.js` | Aplica preferencias al DOM (`data-theme`, `data-accent`, fondos, Dock) y escucha eventos. |
| `windowManager.js` | Ventanas: geometría, arrastre/redimensionado con pointer capture, foco, maximizar, minimizar, cerrar, mosaico (izquierda/derecha, lado a lado y encaje al arrastrar a los bordes con vista previa), área útil que reserva el Dock (el widget queda debajo de las ventanas), persistencia de límites. |
| `dock.js` | Dock dinámico según apps fijadas y preferencias; tooltips, indicador de app en ejecución y revelado con autoocultado. |
| `launchpad.js` | Launchpad con búsqueda, navegación por teclado y apertura de apps. |
| `menubar.js` | Menús desplegables, reloj, estado de BD y Centro de control. |
| `dialogs.js` | Modales de confirmación/ayuda y modal genérico con foco gestionado. |
| `pwa.js` | Registro del service worker, detección de actualización, instalación y comprobación manual. |
| `toast.js` | Notificaciones no bloqueantes con acción opcional. |
| `icons.js` | Iconos SVG internos (sin fuentes ni CDN externos). |
| `charlas.js` | Monitor global de Charlas: mensajes sin leer (sondeo, notificación con «Abrir» y sincronización con el indicador del Dock) y mensajes de hoy para el widget (consulta `/api/charlas/today` con el rango del día local). |
| `tareas.js` | Monitor global de tareas pendientes (sondeo, control de vencidas/para hoy, lista de tareas de hoy y sincronización con el indicador rojo del Dock y el widget). |
| `tasksWidget.js` | Widget de escritorio «Tareas de hoy»: lista del día, contador, estado de error con reintento, crear/abrir Tareas y concluir tareas desde el escritorio; se oculta si no hay tareas para hoy. |
| `charlasWidget.js` | Widget de escritorio «Charlas de hoy»: mensajes del día con remitente/hora/texto o imagen, contador, actualizar/abrir Charlas y salto directo a la conversación; se oculta si no hay mensajes hoy. |
| `events.js`, `utils.js`, `constants.js` | Bus de eventos, utilidades (`escapeHtml`, `iconUrl`, atajos) y constantes de UI. |

La aplicación SISTEMA vive en `frontend/public/js/apps/system/index.js` (vistas generales y de configuración) y `frontend/public/js/apps/system/admin.js` (Empresas, Usuarios y accesos, clave). Se registra en `frontend/public/js/apps/index.js` mediante el registro de aplicaciones (`appRegistry.js`). El registro define `id`, metadatos, `mount`, `unmount` y `iconUrl`; las ventanas se crean con `wm.openApp(id, opciones)`. `main.js` coordina el arranque, la pantalla de acceso, el cierre de sesión, la caducidad de sesión y el sondeo de salud.

### Versión

- `backend/src/version.js` y `frontend/server/version.js` leen `<raíz>/VERSION`, validan el patrón `^Alpha \d{2}\.\d{4}\.\d{4}$` y, si el archivo falta o no es válido, calculan la versión con la fecha actual para no romper el arranque.
- `formatVersion(fecha)` documenta el orden `YY.MMDD.HHSS` (mes antes que día; hora y segundos) y está cubierto por pruebas.
- `scripts/version.mjs` actualiza `VERSION`, `package.json` (raíz, backend, frontend), `package-lock.json` y `const VERSION` de `frontend/public/sw.js`. La caché usa el nombre `dinamic-os-alpha-YY.MMDD.HHSS-shell`.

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

- **Backend** (`backend/tests/*.test.js`): 82 pruebas en 10 suites (`api.test.js` y `tls.test.js`). `api.test.js` arranca el servidor real en un puerto libre contra SQL Server, inicia sesión con la cuenta administradora inicial, restablece preferencias y SISTEMA a fábrica antes y después, y valida salud/bootstrap, versión Alpha, cabeceras y CSP de API, CORS, preferencias, aplicaciones, autenticación y sesiones (401, credenciales, `/auth/me`, `/auth/session`, logout, cambio de clave), catálogo de accesos en `dbo.permissions`, registro de empresas (validación, normalización, duplicados, transacción con administrador), aislamiento multiempresa, gestión de usuarios y accesos, protecciones del último administrador activo y autoprotección de la propia cuenta, **Charlas** (contactos por empresa y por plataforma, texto y lectura, validación de contenido, adjunto de imagen con acceso solo para participantes, límite de 2 MB y formato, paginación, ausencia de rutas de DELETE/bloqueo y cuentas desactivadas o eliminadas) y **Noticias** (app sembrada y orden del Dock, solo administración publica, validación de título/mensaje/imagen, imagen accesible con sesión, aviso automático por Charlas a los usuarios activos y límite de 2 MB), y **Tareas** (app sembrada y orden del Dock, sesión obligatoria, validación de nombre/fecha/descripción, aislamiento entre usuarios, orden de pendientes por fecha y concluidas al final, concluir y reabrir, y resumen de pendientes/vencidas/para hoy para el indicador del Dock y la lista `today` del widget). Las empresas y usuarios de prueba se crean con prefijo `TST-…` y sus noticias, tareas y mensajes se eliminan al terminar. Las pruebas validan también que ninguna aplicación tiene activado el inicio automático de fábrica, que la ampliación del Dock está apagada de fábrica y que `/api/charlas/today` filtra por día y solo devuelve mensajes propios. `tls.test.js` valida la CA local, la firma del certificado, la reutilización/renovación, un servidor HTTPS real y el formato `Alpha YY.MMDD.HHSS`. Requiere SQL Server disponible.
- **Frontend** (`frontend/tests/server.test.js`): 13 pruebas en 4 suites, sin base de datos. Arranca el servidor del frontend en puertos libres y valida el escritorio (`/`, `/index.html`, `/config.js` antes del módulo), cabeceras y CSP con el origen de la API, estáticos y caché, rutas SPA y `404`, `/config.js` derivado del host/puerto/`API_URL`, manifest, service worker, versión de caché Alpha, que los 56 recursos precacheados existen, y un servidor HTTPS real con certificado autofirmado.

Notas:

- El test del backend modifica la base de datos (preferencias, SISTEMA y datos `TST-…`) y restaura los valores de fábrica al empezar y al terminar; no toca la cuenta `admin` ni las empresas reales.
- Los certificados generados por los tests van a directorios temporales; no tocan `certs/`.
- Para pruebas E2E manuales con Playwright/Chrome: arranca `npm start`, abre `http://127.0.0.1:8080` (la API está en `http://127.0.0.1:3000`), inicia sesión con `admin` / `DinamicOS!2025` y comprueba el escritorio, SISTEMA › Empresas, SISTEMA › Usuarios y accesos, cambio de clave, cierre de sesión, ventanas, Dock, Launchpad, menús, Centro de control, PWA/offline y móvil; para HTTPS arranca `npm run start:https` y confía en la CA local si quieres probar el service worker.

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
| `npm run version` no cambia la versión | El formato `HHSS` usa hora y segundos; si se ejecuta dos veces en el mismo segundo puede coincidir. Vuelve a ejecutarlo o pasa una versión explícita. |
| Regeneré los certificados y vuelve el aviso | `npm run certs` crea una CA nueva; vuelve a ejecutar `npm run certs:trust` y reinicia el navegador. |
| El contenedor `DINAMIC` ya existe y `npm run db:up` no arranca | No ejecutes `db:up`: ya tienes SQL Server en `127.0.0.1:1433`. `docker-compose.yml` es para instalaciones nuevas (contenedor `dinamic-os-sqlserver`). |
| `npm run desktop` falla con «Electron no encontrado» | Ejecuta antes `npm run desktop:install`. |

## Notas y límites del prototipo

- El auto-registro público de empresas no existe: solo la administración de plataforma (`admin`) registra empresas y crea su administrador. No hay recuperación de clave por correo ni verificación en dos pasos; una persona administradora puede asignar una clave nueva desde Usuarios y accesos.
- Las preferencias de escritorio (apariencia, fondo, Dock, reloj) son globales para toda la instalación; la gestión de usuarios y la pertenencia a empresas sí están aisladas por empresa.
- El catálogo de accesos se siembra con cuatro permisos de SISTEMA y se guarda en `dbo.permissions`; no hay todavía una interfaz para añadir accesos nuevos (se pueden insertar en la tabla). Charlas, Noticias y Tareas no exigen permiso alguno: cualquiera con sesión iniciada puede usarlas; en Noticias solo la administración de plataforma puede publicar y en Tareas cada cuenta gestiona solo sus propias tareas.
- Los mensajes de Charlas no se pueden borrar ni bloquear a propósito, las noticias no se pueden eliminar desde la interfaz y las tareas no se pueden editar ni eliminar (sólo crear, concluir y reabrir); son limitaciones de diseño del prototipo, no omisiones.
- Los certificados locales son autofirmados (CA propia) y sirven para desarrollo/pruebas; en producción usa certificados de confianza pública o corporativa.
- El backend no sirve el frontend y el frontend no sirve la API: son dos servidores y dos módulos independientes que se comunican por CORS.
- No se usan fuentes externas, CDNs ni frameworks de UI; todos los iconos, fondos y estilos son locales.
- La integración con Electron está preparada pero no empaquetada; el binario de Electron no se incluye.
- Los archivos `.env` y el material de claves (`certs/`, `backend/certs/`, `frontend/certs/`) nunca deben commitearse.

---

**Dinamic OS `Alpha 26.1231.1130`** — escritorio, API, PWA, autenticación, plataforma multiempresa, mensajería interna (Charlas), noticias de la plataforma y tareas personales listos para crecer.
