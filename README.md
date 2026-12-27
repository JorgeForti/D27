# Dinamic OS

**Un escritorio multi-aplicaciones instalable (PWA) con estética macOS**, construido con JavaScript vanilla (sin frameworks ni bundler), Node.js (Express 5) y SQL Server. La configuración del escritorio y de las aplicaciones se guarda de verdad en la base de datos, no en memoria.

> **Versión del prototipo:** `0.1.0` · Primera aplicación incluida: **SISTEMA**.

---

## Índice

1. [Qué incluye](#qué-incluye)
2. [Requisitos](#requisitos)
3. [Puesta en marcha](#puesta-en-marcha)
4. [Variables de entorno](#variables-de-entorno)
5. [Scripts disponibles](#scripts-disponibles)
6. [El escritorio](#el-escritorio)
7. [La aplicación SISTEMA](#la-aplicación-sistema)
8. [Atajos de teclado y gestos](#atajos-de-teclado-y-gestos)
9. [PWA: instalación y funcionamiento sin conexión](#pwa-instalación-y-funcionamiento-sin-conexión)
10. [Arquitectura](#arquitectura)
11. [API HTTP](#api-http)
12. [Cómo añadir una aplicación nueva](#cómo-añadir-una-aplicación-nueva)
13. [Pruebas](#pruebas)
14. [Aplicación de escritorio con Electron](#aplicación-de-escritorio-con-electron)
15. [Solución de problemas](#solución-de-problemas)
16. [Notas y limitaciones del prototipo](#notas-y-limitaciones-del-prototipo)

---

## Qué incluye

- **Escritorio completo**: fondo de pantalla (5 fondos generados localmente), barra de menús superior, Dock con iconos, Aplicaciones (Launchpad), Papelera y Centro de control.
- **Gestor de ventanas propio**: arrastrar, redimensionar desde 8 puntos, minimizar / maximizar / cerrar con los semáforos, maximizar con doble clic, restaurar desde el Dock, capas separadas para ventanas «siempre por encima», persistencia de tamaño y posición y auto-maximizado en pantallas pequeñas (móvil).
- **Aplicación SISTEMA** con cinco secciones: *General*, *Apariencia*, *Escritorio y Dock*, *Aplicaciones* y *Acerca de*. Cada ajuste se guarda al instante (estilo macOS), con actualización optimista y reversión automática si el servidor falla.
- **Persistencia real en SQL Server**: preferencias globales (fila única) y una ficha por aplicación con su comportamiento (activa, en el Dock, inicio automático, tamaño por defecto, varias ventanas, siempre encima, notificaciones, recordar ventana).
- **PWA instalable**: manifest, iconos 192/512 y maskable, service worker con precaché del shell, pantalla de instalación y funcionamiento sin conexión (el shell se sirve desde el service worker y la configuración desde `localStorage`; los cambios se bloquean y revierten con aviso hasta recuperar la conexión).
- **Diseño adaptable** a escritorio y móvil (probado a 1440×900 y 390×844), con modo claro/oscuro, seis acentos, movimiento reducido y transparencia reducida.
- **Listo para Electron**: el mismo servidor puede arrancarse embebido en una ventana nativa (`electron/main.cjs`).
- **Sin recursos externos**: ni CDN, ni fuentes remotas, ni imágenes de terceros. Todos los iconos y fondos se generan con `scripts/generate-assets.mjs`.

---

## Requisitos

| Componente | Versión / notas |
| --- | --- |
| **Node.js** | ≥ 20 (probado con Node 26) y npm |
| **SQL Server** | SQL Server 2019/2022 o Azure SQL Edge (Docker). Acceso a un usuario con permisos para crear la base de datos `DinamicOS`. |
| **Docker** *(opcional)* | Solo si no tienes ya un SQL Server. El `docker-compose.yml` incluido levanta **Azure SQL Edge**, compatible con Apple Silicon (arm64) y x86-64. |
| **Navegador** | Chrome, Edge, Brave o Safari actualizados (la instalación PWA completa funciona mejor en Chromium). |

> En este entorno ya existe un contenedor de SQL Server (`DINAMIC`, azure-sql-edge) escuchando en `127.0.0.1:1433` y el archivo `.env` está configurado para usarlo. En ese caso **no** ejecutes `npm run db:up` (chocaría con el puerto 1433): basta con `npm install` y `npm start`.

---

## Puesta en marcha

```bash
# 1) Dependencias
npm install

# 2) Configuración: copia la plantilla y ajusta la contraseña real de SQL Server
cp .env.example .env
#    Edita .env → DB_PASSWORD=... (y DB_USER / DB_PORT si aplica)

# 3) SQL Server (solo si NO tienes ya uno escuchando en el puerto 1433)
npm run db:up        # levanta el contenedor del docker-compose.yml
# npm run db:down    # lo detiene (los datos quedan en el volumen)

# 4) Arrancar
npm start            # http://localhost:3000
```

Al primer arranque el servidor:

1. Se conecta a `master` y **crea la base de datos `DinamicOS`** si no existe.
2. Aplica `server/schema.sql` (idempotente): tablas `dbo.system_settings` y `dbo.apps`.
3. Siembra la fila única de preferencias y la aplicación `sistema` (con inicio automático activado).
4. Conecta la app a la base y queda escuchando en `http://127.0.0.1:3000` (configurable con `HOST`/`PORT`).

Si SQL Server no está disponible, el servidor **no se cae**: sigue arrancando, la API responde `503 DB_UNAVAILABLE` y se reintenta la conexión en segundo plano cada 5 segundos. Cuando levantas la base, la app se recupera sola (la barra de menús indica el estado de SQL Server y el escritorio resincroniza al volver).

Para desarrollo con recarga del servidor: `npm run dev` (`node --watch`).

Abre **http://localhost:3000** en el navegador. SISTEMA se abre automáticamente al iniciar sesión en el escritorio (inicio automático).

---

## Variables de entorno

Archivo `.env` en la raíz (ignorado por git; `.env.example` es la plantilla).

| Variable | Por defecto | Descripción |
| --- | --- | --- |
| `PORT` | `3000` | Puerto HTTP del servidor. |
| `HOST` | `127.0.0.1` | Interfaz de escucha. Usa `0.0.0.0` para probar desde el móvil en la misma red (la PWA requiere HTTPS o `localhost`). |
| `NODE_ENV` | `development` | `development`, `production` o `test` (en `test` se silencian los logs de conexión). |
| `DB_SERVER` | `127.0.0.1` | Host de SQL Server. |
| `DB_PORT` | `1433` | Puerto de SQL Server. |
| `DB_NAME` | `DinamicOS` | Base de datos (solo letras, números y `_`). Se crea si no existe. |
| `DB_USER` | `sa` | Usuario de SQL Server. |
| `DB_PASSWORD` | — | Contraseña real (la plantilla trae `DinamicOS!2025` como marcador). Si contiene `#` o espacios, entrecomíllala. |
| `DB_ENCRYPT` | `false` | Cifrado TLS de la conexión a SQL Server. |
| `DB_TRUST_SERVER_CERTIFICATE` | `true` | Acepta certificados autofirmados (habitual en local/Docker). |
| `DB_CONNECT_TIMEOUT_MS` | `12000` | Tiempo máximo del intento de conexión. |

No subas `.env` a ningún repositorio y no uses la contraseña de ejemplo en producción.

---

## Scripts disponibles

| Script | Qué hace |
| --- | --- |
| `npm start` | Arranca servidor + API + escritorio en `http://localhost:3000`. |
| `npm run dev` | Igual, con `node --watch` para recargar el servidor al editar el backend. |
| `npm run db:up` | Levanta SQL Server (Azure SQL Edge) con Docker Compose. |
| `npm run db:down` | Detiene el contenedor de SQL Server (conserva el volumen de datos). |
| `npm run assets` | Regenera iconos (SVG/PNG) y fondos de pantalla en `public/assets/` con Sharp. Requiere `scripts/assets/wallpapers/*.svg`. |
| `npm test` | Pruebas de integración de la API con el runner de Node (`node --test`). Necesitan SQL Server disponible. |
| `npm run desktop:install` | Instala Electron como dependencia de desarrollo (descarga el binario). |
| `npm run desktop` | Abre Dinamic OS en una ventana nativa de Electron (requiere el paso anterior). |

---

## El escritorio

### Barra de menús

- **Marca «Dinamic OS»**: Acerca de Dinamic OS · Ajustes del Sistema… · Abrir Aplicaciones · Instalar Dinamic OS… · Reiniciar escritorio…
- **Menú de la aplicación activa**: Acerca de… · Ajustes… · Ocultar · Salir. Sin ventanas activas muestra Abrir Sistema · Abrir Aplicaciones · Reiniciar escritorio…
- **Archivo**: Nueva ventana (cuando la app permite varias ventanas; deshabilitado si no) · Cerrar ventana · Cerrar todas las ventanas.
- **Ventana**: Minimizar · Maximizar / Restaurar tamaño · Traer todas al frente.
- **Ayuda**: Atajos de teclado · Abrir Aplicaciones · Instalar Dinamic OS… · Acerca de Dinamic OS.
- **Zona derecha**: estado de SQL Server (conectado / sin conexión, con detalle), botón del **Centro de control**, y reloj (24 h o 12 h, con segundos opcionales).
- Navegación completa con teclado en los menús (flechas, `Inicio`/`Fin`, `Esc`); los menús se cierran al hacer clic fuera.

### Centro de control

Panel rápido con el perfil del usuario y controles reales: apariencia (Automático / Claro / Oscuro), interruptores para *Ocultar el Dock automáticamente*, *Ampliar iconos del Dock* y *Reducir movimiento*, cambio al siguiente fondo de pantalla (ciclo entre los 5) y botón *Abrir ajustes de Sistema*. El resto de opciones (acento, tamaño y posición del Dock, transparencia, nombre de usuario) están en SISTEMA.

### Dock

- Iconos de aplicaciones fijadas al Dock (desde la ficha de cada app en SISTEMA › Aplicaciones), **Aplicaciones** (Launchpad) y **Papelera** (avisa de que está vacía).
- Posición **inferior, izquierda o derecha**; tamaño **pequeño, mediano o grande**; **magnificación** configurable; **auto-ocultar** con franja de aparición (y se vuelve a ocultar al salir con el ratón).
- Indicador de aplicación en ejecución, tooltips, animación de rebote al abrir y restauración de ventanas minimizadas.
- En pantallas táctiles (sin hover) el auto-ocultar no esconde el Dock para que siga siendo usable.

### Ventanas

- Arrastre por la barra de título y **redimensionado por los 8 tiradores** (bordes y esquinas) con captura de puntero; tamaño mínimo por aplicación (SISTEMA: 760×520).
- **Semáforos**: cerrar, minimizar y maximizar/restaurar. Doble clic en la barra de título maximiza o restaura.
- El **área útil** descuenta la barra de menús, los márgenes y el Dock (cuando está visible y no auto-oculto).
- Ventanas **siempre por encima** en una capa superior (`#windows-top-layer`); el resto en `#windows-layer`.
- Si la app tiene «Recordar tamaño y posición», la geometría se guarda en `localStorage` (`dinamic.os.window.<appId>`) y se restaura (siempre dentro del área útil actual).
- En ventanas pequeñas (área útil < 720 px de ancho o < 480 px de alto, p. ej. móvil) las ventanas nacen maximizadas.
- Varias ventanas por aplicación cuando la app lo permite (`allowMultiple`); cada ventana nueva se desplaza ligeramente respecto a la anterior.

### Aplicaciones (Launchpad)

Superposición a pantalla completa con búsqueda instantánea, tarjetas de las aplicaciones habilitadas, estado vacío cuando no hay coincidencias y apertura con clic, `Enter` o `Esc` para cerrar. Se abre desde el Dock, desde el menú Ayuda/Marca o con `⌥L` / `Alt+L`.

### Avisos y diálogos

- **Toasts** no bloqueantes (éxito, información, aviso, error) con barra de tiempo y botón de cierre; las notificaciones de prueba de una app muestran su icono.
- **Diálogos modales** accesibles (foco atrapado, `Esc`, clic en el fondo para descartar, foco inicial en *Cancelar* en acciones destructivas): confirmar reinicio del escritorio, restaurar aplicación, atajos de teclado, ayuda de instalación.

---

## La aplicación SISTEMA

Todas las secciones **autoguardan** cada cambio contra la API (sin barra de «Guardar»). La interfaz se actualiza al instante y, si el guardado falla, se revierte el control y se muestra un toast de error.

| Sección | Contenido |
| --- | --- |
| **General** | Perfil (nombre de usuario, 1–40 caracteres, se guarda al salir del campo o con `Enter`; `Esc` cancela), formato de reloj (24 h / segundos), información de la sesión. |
| **Apariencia** | Tema (Automático / Claro / Oscuro), acento (azul, púrpura, rosa, naranja, verde, grafito), fondo de pantalla (Sonoma, Amanecer, Bosque, Océano, Grafito), reducir transparencia y reducir movimiento. Los cambios se aplican al escritorio al instante. |
| **Escritorio y Dock** | Posición del Dock (inferior / izquierda / derecha), tamaño (pequeño / mediano / grande), ampliación al pasar el cursor, ocultar automáticamente, reloj de 24 horas, mostrar segundos y vista previa del reloj en tiempo real. |
| **Aplicaciones** | Lista de aplicaciones instaladas (desde SQL Server) y ficha por app: activa, mostrar en el Dock, iniciar automáticamente, recordar tamaño y posición, ancho y alto predeterminados (760–1600 × 520–1000, con ajuste y aviso si se sale de rango), permitir varias ventanas, siempre por encima, notificaciones, notificación de prueba y **Restaurar** valores de fábrica. |
| **Acerca de** | Versión, entorno real (Node.js, Express, versión de SQL Server, base de datos, estado de la PWA), botón **Buscar actualizaciones** e información del proyecto. |

Reglas destacadas:

- **SISTEMA es una app protegida**: no se puede desactivar ni quitar del Dock. La interfaz deshabilita esos interruptores y el servidor rechaza el intento con `422 VALIDATION_ERROR`.
- Cambiar **Apariencia** o cualquier preferencia se aplica al instante en todo el escritorio (tema, acento, Dock, reloj) y persiste en SQL Server.
- **Restaurar** en SISTEMA › Aplicaciones pide confirmación y devuelve la app a sus valores de fábrica (para SISTEMA: 980×650, inicio automático, etc.).
- **Reiniciar escritorio** (menú de marca) pide confirmación, cierra las ventanas y vuelve a abrir las apps con inicio automático.
- El ajuste de tamaño por defecto de una app se valida contra sus columnas `min_width` / `min_height` de la base de datos.
- Búsqueda de ajustes en la barra lateral: filtra secciones y apps, con `Esc` para limpiar y `Enter`/flechas para navegar.

---

## Atajos de teclado y gestos

Se usa la tecla **Alt** (en macOS, **Opción ⌥**) en lugar de `Ctrl`/`Cmd` para no chocar con los atajos del navegador.

| Atajo | Acción |
| --- | --- |
| `Alt` + `,` (`⌥,`) | Abrir SISTEMA (si ya está abierto, lo trae al frente) |
| `Alt` + `L` (`⌥L`) | Abrir / cerrar Aplicaciones (Launchpad) |
| `Alt` + `W` (`⌥W`) | Cerrar la ventana activa |
| `Alt` + `M` (`⌥M`) | Minimizar la ventana activa |
| `Alt` + `N` (`⌥N`) | Nueva ventana de la app activa (si permite varias) |
| `Alt` + `Q` (`⌥Q`) | Salir de la aplicación activa (cierra todas sus ventanas) |
| `Esc` | Cerrar menús, diálogos, Launchpad o búsqueda |

Gestos: arrastrar la barra de título para mover, arrastrar bordes/esquinas para redimensionar, doble clic en la barra de título para maximizar/restaurar y clic en una ventana para traerla al frente. La lista también está disponible en **Ayuda › Atajos de teclado**.

---

## PWA: instalación y funcionamiento sin conexión

- **Manifest** (`public/manifest.webmanifest`): nombre, idioma `es`, `display: standalone`, `start_url: /`, iconos 192/512 y maskable, y dos accesos directos:
  - `/?app=sistema&section=apariencia`
  - `/?app=sistema&section=aplicaciones`

  Los enlaces profundos `?app=<id>&section=<sección>` abren la app instalada al arrancar (SISTEMA interpreta `section`; si la app no existe se avisa con un toast) y limpian la URL para que recargar no la vuelva a abrir.
- **Instalación**: en Chrome/Edge/Brave aparece el botón de instalar de la barra de direcciones o el menú *Instalar Dinamic OS*; en SISTEMA › Acerca de o en el menú de marca puedes abrir la ayuda de instalación. Al instalar se abre en su propia ventana con acceso directo.
- **Service Worker** (`public/sw.js`):
  - Precaché del shell completo (HTML, CSS, JS, iconos y fondos) en la caché `dinamic-os-v0.1.0-3-shell`.
  - Navegaciones: red primero, con caída a `index.html` en caché.
  - Recursos estáticos: caché primero. La API (`/api/…`) **nunca** se cachea.
  - Si se publica una versión nueva del service worker, muestra el toast **«Nueva versión disponible»** con el botón *Actualizar*; al pulsarlo se activa el nuevo worker y se recarga el escritorio.
- **Sin conexión**: al recargar sin red, el shell sale del service worker y la configuración de la última sesión se lee de `localStorage` (`dinamic.os.bootstrap.v1`). Se muestra el aviso **«Modo sin conexión»** y la barra de menús / SISTEMA indican *Sin conexión · modo local*. Cualquier intento de cambio se revierte y muestra el error *«No se pudo guardar el ajuste»*. Al volver la red se resincroniza todo, se avisa con el toast **«De nuevo en línea»** y los cambios vuelven a guardarse.

> **Importante al modificar archivos del frontend**: si cambias cualquier archivo incluido en `PRECACHE` de `public/sw.js`, sube el número de `VERSION` (p. ej. `dinamic-os-v0.1.0-4`) para que los clientes con la versión anterior reciban la nueva caché. La prueba `npm test` verifica que todos los recursos de `PRECACHE` existen realmente.

---

## Arquitectura

```text
D27/
├─ server/                    Backend ESM (Node.js + Express 5 + mssql)
│  ├─ app.js                  App Express, API, estáticos, CSP, errores y startServer()
│  ├─ config.js               Lectura de .env (dotenv) y configuración congelada
│  ├─ db.js                   Conexión a SQL Server, creación de BD, esquema y reconexión
│  ├─ schema.sql              Tablas dbo.system_settings y dbo.apps + siembra inicial
│  ├─ defaults.js             Contrato de ajustes: valores por defecto, reglas y apps protegidas
│  ├─ validation.js           Validación de PATCH de preferencias y de aplicaciones
│  ├─ repository.js           Acceso a datos (SELECT/UPDATE/INSERT) y mapeo a camelCase
│  └─ errors.js               Errores HTTP tipados (validación, 404, BD no disponible…)
├─ public/                    Frontend servido como estático (sin bundler)
│  ├─ index.html              Shell del escritorio (DOM base)
│  ├─ manifest.webmanifest    Manifest PWA
│  ├─ sw.js                   Service Worker (precaché y estrategias de red)
│  ├─ css/                    base.css · shell.css · windows.css · system.css
│  ├─ js/
│  │  ├─ main.js              Arranque, enlace profundo, inicio automático, atajos, salud
│  │  ├─ apps/
│  │  │  ├─ index.js          Registro de aplicaciones del cliente
│  │  │  └─ system/index.js   Aplicación SISTEMA (markup y lógica)
│  │  └─ core/                Módulos del shell (ver abajo)
│  └─ assets/                 Iconos SVG/PNG y fondos JPG generados localmente
├─ scripts/
│  ├─ generate-assets.mjs     Genera iconos y fondos con Sharp
│  └─ assets/wallpapers/      Fuentes SVG de los fondos
├─ tests/api.test.js          Pruebas de integración de la API (node:test)
├─ electron/main.cjs          Proceso principal de Electron (servidor embebido + ventana)
├─ docker-compose.yml         SQL Server (Azure SQL Edge) con healthcheck y volumen
├─ .env.example               Plantilla de variables de entorno
└─ package.json               Scripts y dependencias (express, mssql, dotenv; sharp dev)
```

### Backend

- **ESM** (`"type": "module"`) con Express 5, `mssql` 12 y `dotenv` 18. `sharp` solo se usa en desarrollo para generar recursos.
- **Base de datos**: `dbo.system_settings` (fila única con `id = 1` y `CHECK`) y `dbo.apps` (una fila por aplicación: `id`, `name`, `description`, `icon`, `version`, flags de comportamiento, tamaños, `min_width`/`min_height`…).
- **SQL parametrizado** en todas las consultas (`mssql` request inputs) y validación estricta en servidor de cada `PATCH` (claves desconocidas, tipos, rangos, enums).
- **Errores consistentes** en JSON: `{ "error": { "code", "message", "details" } }` → `400 INVALID_JSON`, `404 NOT_FOUND`, `413 PAYLOAD_TOO_LARGE`, `422 VALIDATION_ERROR`, `503 DB_UNAVAILABLE`, `500 INTERNAL_ERROR`.
- **Cabeceras de seguridad** en todas las respuestas: CSP sin `unsafe-eval` ni scripts inline, `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`; `Cache-Control: no-store` en la API y en `sw.js`.
- **`startServer({ port, host, silent })`** se exporta para reutilizarlo desde Electron y desde las pruebas (con `port: 0` el sistema asigna un puerto libre).

### Frontend (JavaScript vanilla, módulos ES nativos)

| Módulo (`public/js/core/`) | Responsabilidad |
| --- | --- |
| `api.js` | Cliente HTTP (`fetch` con timeout), `ApiError` y detección de error de red. |
| `store.js` | Estado global: preferencias, apps y sistema. Actualizaciones optimistas con tokens por clave, rollback en fallo, caché de bootstrap en `localStorage` y eventos. |
| `events.js` | Bus de eventos mínimo (`on`, `emit`). |
| `appRegistry.js` | Registro de definiciones de aplicaciones para el cliente. |
| `windowManager.js` | Ciclo de vida de ventanas, capas, geometría, arrastre/redimensionado con captura de puntero, maximizar/minimizar, persistencia y notificaciones de apps. |
| `dock.js` | Dock: posiciones, tamaños, magnificación, auto-ocultar, apertura/restauración de apps desde los iconos, Launchpad y Papelera. |
| `launchpad.js` | Superposición de Aplicaciones con búsqueda y navegación por teclado. |
| `menubar.js` | Menús (marca, app activa, Archivo, Ventana, Ayuda), reloj, estado de BD y Centro de control. |
| `preferences.js` | Aplica las preferencias al DOM (`data-theme`, `data-accent`, fondo, Dock, movimiento…). |
| `dialogs.js` / `toast.js` | Diálogos modales accesibles y avisos no bloqueantes. |
| `pwa.js` | Registro del service worker, evento `beforeinstallprompt`, actualizaciones y estado de instalación. |
| `utils.js` / `constants.js` / `icons.js` | Utilidades (fechas, atajos, iconos SVG, helpers DOM) y constantes de interfaz. |

Flujo de estado: `api.bootstrap()` → `store` → eventos (`prefs:changed`, `apps:changed`, `system:changed`) → `preferences`, `menubar`, `dock`, `SISTEMA`, `windowManager`. Ante un cambio en SISTEMA se aplica primero en el estado/DOM, se envía el `PATCH` y, si falla, se restaura el valor anterior y se muestra un toast (y `console` limpio). Los tokens por clave evitan que una respuesta antigua pise un cambio más reciente.

### Datos en el navegador

| Clave de `localStorage` | Uso |
| --- | --- |
| `dinamic.os.bootstrap.v1` | Última copia de preferencias/apps/sistema para arrancar sin conexión (solo se usa si falla la red; nunca ante un `503`). |
| `dinamic.os.window.<appId>` | Geometría de la última ventana normal de cada app (si `rememberWindow` está activo). |

---

## API HTTP

Base: `http://localhost:3000/api`. Respuestas en JSON, `Cache-Control: no-store`.

| Método | Ruta | Descripción |
| --- | --- | --- |
| `GET` | `/api/health` | Estado del servicio y de SQL Server (`ok`, `version`, `database…`). `200` si la BD está conectada; `200` con `ok:false`/`degraded` si el servidor vive pero la BD no. |
| `GET` | `/api/bootstrap` | `{ preferences, apps, system }` para arrancar el escritorio. `503` si la BD no está disponible. |
| `GET` | `/api/preferences` | Preferencias globales actuales. |
| `PATCH` | `/api/preferences` | Actualiza una o varias preferencias. Devuelve las preferencias completas. |
| `GET` | `/api/apps` | Lista de aplicaciones instaladas. |
| `GET` | `/api/apps/:id` | Ficha de una aplicación (`404` si no existe). |
| `PATCH` | `/api/apps/:id` | Actualiza ajustes de comportamiento de la app. Devuelve la app completa. |
| `POST` | `/api/apps/:id/reset` | Restaura la app a sus valores de fábrica (`APP_DEFAULTS`). Devuelve la app. |

### Preferencias (`PATCH /api/preferences`)

| Clave | Tipo / valores | Por defecto |
| --- | --- | --- |
| `appearance` | `auto` · `light` · `dark` | `auto` |
| `accent` | `blue` · `purple` · `pink` · `orange` · `green` · `graphite` | `blue` |
| `wallpaper` | `sonoma` · `amanecer` · `bosque` · `oceano` · `grafito` | `sonoma` |
| `dockSize` | `small` · `medium` · `large` | `medium` |
| `dockPosition` | `bottom` · `left` · `right` | `bottom` |
| `dockMagnify`, `dockAutoHide`, `reduceMotion`, `reduceTransparency`, `clock24`, `showSeconds` | booleanos | `dockMagnify: true`, `clock24: true`, resto `false` |
| `userName` | texto, 1–40 caracteres tras recortar; vacío → `Invitado` | `Invitado` |

### Aplicaciones (`PATCH /api/apps/:id`)

| Clave | Tipo / regla | Por defecto |
| --- | --- | --- |
| `enabled` | booleano | `true` |
| `pinnedToDock` | booleano | `true` |
| `autoStart` | booleano | `true` |
| `rememberWindow` | booleano | `true` |
| `defaultWidth` | entero entre `min_width` de la app y `1600` | `980` |
| `defaultHeight` | entero entre `min_height` de la app y `1000` | `650` |
| `allowMultiple` | booleano | `false` |
| `alwaysOnTop` | booleano | `false` |
| `notifications` | booleano | `true` |

- `sistema` es **protegida**: `enabled: false` o `pinnedToDock: false` → `422` con el mensaje `"Sistema" es una aplicación del sistema y no se puede desactivar ni ocultar del Dock.` (los valores `true` sí se aceptan).
- Cuerpo vacío, no objeto, clave desconocida, tipo incorrecto o fuera de rango → `422 VALIDATION_ERROR` sin modificar lo ya guardado.
- App inexistente → `404 NOT_FOUND`. Ruta `/api/…` desconocida → `404` JSON.
- Cualquier otra ruta `GET` que acepte HTML devuelve el escritorio (`index.html`), para que los enlaces profundos y la PWA funcionen.

Ejemplos:

```bash
curl http://localhost:3000/api/bootstrap

curl -X PATCH http://localhost:3000/api/preferences \
  -H 'Content-Type: application/json' \
  -d '{"appearance":"dark","accent":"purple","userName":"Ana"}'

curl -X PATCH http://localhost:3000/api/apps/sistema \
  -H 'Content-Type: application/json' \
  -d '{"defaultWidth":1200,"alwaysOnTop":true}'

curl -X POST http://localhost:3000/api/apps/sistema/reset
```

---

## Cómo añadir una aplicación nueva

El escritorio no tiene apps «hardcodeadas» en el shell: la lista de aplicaciones, su presencia en el Dock, el inicio automático y su comportamiento salen de la tabla `dbo.apps`. Añadir una app son cuatro pasos:

### 1. Crea su módulo de interfaz

`public/js/apps/calculadora/index.js`:

```js
import { escapeHtml } from '../../core/utils.js';

function mount(ctx) {
  ctx.setTitle('Calculadora');
  ctx.root.innerHTML = `
    <div class="calc">…</div>
  `;
  // ctx.root es el cuerpo de la ventana (un elemento propio por ventana).
  const onClick = () => ctx.notify({ title: 'Calculadora', message: 'Listo.' });
  ctx.root.addEventListener('click', onClick);

  // Devolver una función (o { destroy }) permite limpiar al cerrar la ventana.
  return () => ctx.root.removeEventListener('click', onClick);
}

export const calculadoraApp = {
  id: 'calculadora',                         // debe coincidir con dbo.apps.id
  iconUrl: '/assets/icons/app-calculadora.svg',
  mount,
};
```

`ctx` que recibe `mount` (lo crea `windowManager.js`):

| Miembro | Descripción |
| --- | --- |
| `ctx.windowId`, `ctx.root`, `ctx.launchParams` | Identificador, contenedor de la ventana y parámetros de apertura. |
| `ctx.getApp()`, `ctx.getPreferences()`, `ctx.getSystemInfo()` | Lectura del estado actual (ajustes de la app, preferencias y sistema). |
| `ctx.setTitle(texto)` | Cambia el título visible de la ventana. |
| `ctx.onCommand(handler)` | Recibe órdenes de «Nueva ventana» del menú Archivo (devuelve función para desuscribirse). |
| `ctx.notify({ title, message, … })` | Lanza una notificación tipo toast si la app tiene `notifications` activado. |
| `ctx.close()`, `ctx.minimize()`, `ctx.toggleMaximize()`, `ctx.focus()` | Controlan la ventana actual. |
| `ctx.openApp(id, opciones)`, `ctx.restartDesktop()` | Abren otra app o reinician el escritorio. |

### 2. Regístrala en el cliente

`public/js/apps/index.js`:

```js
import { registerApp } from '../core/appRegistry.js';
import { systemApp } from './system/index.js';
import { calculadoraApp } from './calculadora/index.js';

export function registerApps() {
  registerApp(systemApp);
  registerApp(calculadoraApp);
}
```

### 3. Inserta su fila en SQL Server

Con la base ya creada (el servidor la crea al arrancar), ejecuta el `INSERT` en `dbo.apps` (o añádelo a `server/schema.sql` para instalaciones nuevas):

```sql
INSERT INTO dbo.apps (
  id, name, description, icon, version,
  enabled, pinned_to_dock, auto_start, remember_window,
  default_width, default_height, min_width, min_height,
  allow_multiple, always_on_top, notifications
)
VALUES (
  N'calculadora', N'Calculadora', N'Calculadora sencilla.', N'calculadora', N'1.0.0',
  1, 1, 0, 1,
  420, 560, 320, 420,
  1, 0, 1
);
```

- `icon` es el nombre lógico: Dock, Launchpad y notificaciones usan `/assets/icons/app-<icon>.svg`. El `iconUrl` opcional de la definición del cliente solo sustituye el icono de la barra de título de la ventana.
- `min_width` / `min_height` definen el tamaño mínimo real de la ventana y el mínimo aceptado al configurar `defaultWidth` / `defaultHeight` en SISTEMA.
- La app aparece automáticamente en **SISTEMA › Aplicaciones**, en el Dock (si `pinned_to_dock = 1` y `enabled = 1`), en el Launchpad y en los menús, con todos sus ajustes editables y persistidos.
- Para proteger una app como SISTEMA (no desactivable ni ocultable del Dock), añádela a `PROTECTED_APPS` en `server/defaults.js`.

### 4. Añade su icono y actualiza el service worker

- Coloca el icono en `public/assets/icons/app-<icon>.svg` (los existentes se generan desde `scripts/generate-assets.mjs`; puedes extenderlo o añadir el SVG a mano).
- Añade los archivos nuevos del módulo, el icono y cualquier otro recurso a `PRECACHE` en `public/sw.js` y **sube `VERSION`**.
- Reinicia el servidor solo si tocaste backend (`server/`). Si solo cambiaste frontend/DB, recarga la página (el servidor estático y el service worker se actualizan con la nueva versión).

---

## Pruebas

```bash
npm test
```

- Runner nativo de Node (`node --test tests/*.test.js`), sin dependencias extra.
- `tests/api.test.js` arranca un servidor real en un puerto libre (`startServer({ port: 0 })`) contra el SQL Server del `.env`, con `NODE_ENV=test`.
- Al empezar fuerza los valores de fábrica (aunque la BD tenga cambios manuales) y al terminar los restaura, además de cerrar el servidor y el pool.
- Cubre: salud y bootstrap, cabeceras de seguridad y CSP, preferencias (persistencia, recorte de texto, valores por defecto, validaciones 422, `400 INVALID_JSON`, no alterar nada ante un PATCH inválido), aplicaciones (listado, ficha, actualización, protección de SISTEMA, rangos, tipos, claves desconocidas, 404, reset a fábrica) y recursos estáticos/PWA (HTML, manifest, service worker y todos los recursos de `PRECACHE`, cache-control, ruta SPA de interfaz frente a 404 JSON en API).

> Requiere SQL Server accesible. Si la base no está levantada, la prueba falla con un mensaje claro indicando que SQL Server debe estar disponible.

---

## Aplicación de escritorio con Electron

El prototipo está preparado para empaquetarse como app de escritorio reutilizando el mismo servidor y el mismo frontend:

```bash
npm run desktop:install   # instala Electron (devDependency, descarga el binario)
npm run desktop           # abre la ventana nativa
```

`electron/main.cjs`:

- Arranca `startServer({ port: 0, host: '127.0.0.1', silent: true })` dentro del proceso principal (puerto libre, solo localhost) y carga esa URL en un `BrowserWindow` de 1440×900 (mínimo 960×600).
- Renderer aislado: `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false` y `devTools` solo en desarrollo.
- Bloquea la navegación fuera del servidor local y abre los enlaces externos en el navegador del sistema; impide `webview`.
- Instancia única (una segunda ejecución enfoca la ventana existente), barra de menús nativa oculta (`autoHideMenuBar`) y atajos de recarga (`F5`, `Ctrl+R`, `⌘R`) deshabilitados en producción.
- Reintenta la conexión a SQL Server cada 5 s si la base no está disponible al abrir.
- Al cerrar la ventana cierra el servidor HTTP y el pool de SQL Server ordenadamente.

**Pendiente para una app de escritorio «de verdad»** (fuera del alcance de este prototipo): empaquetado con `electron-builder`/Forge, incluir `server/` y `public/` en los recursos de la app, icono nativo, configuración de SQL Server desde la interfaz de escritorio, firma/notarización y actualizaciones automáticas.

---

## Solución de problemas

| Síntoma | Causa / solución |
| --- | --- |
| La API responde `503 DB_UNAVAILABLE` y la barra de menús dice *Sin conexión* | SQL Server no está accesible. Comprueba que el contenedor/servicio está arriba (`docker ps`, `npm run db:up` si no tienes otro) y revisa `DB_SERVER`, `DB_PORT`, `DB_USER` y `DB_PASSWORD` en `.env`. La app reintenta cada 5 s y se recupera sola. |
| `EADDRINUSE` al arrancar | El puerto 3000 ya está ocupado (p. ej. otra instancia de Dinamic OS). Cierra la otra o cambia `PORT` en `.env`. |
| El contenedor de Docker no pasa el healthcheck | Espera al `start_period` (20 s + hasta 12 intentos × 10 s) la primera vez, que inicializa el motor. Revisa `docker logs dinamic-os-sqlserver` (no pegues logs con contraseñas). |
| `npm run db:up` falla en el puerto 1433 | Ya tienes un SQL Server escuchando (en este entorno, el contenedor `DINAMIC`). No levantes otro: apunta `.env` a ese servidor. |
| Apple Silicon / ARM | El `docker-compose.yml` usa `mcr.microsoft.com/azure-sql-edge:latest`, compatible con arm64. En un Linux x86-64 puedes cambiarlo por `mcr.microsoft.com/mssql/server:2022-latest`. |
| Cambié archivos del frontend y el navegador muestra la versión antigua | El service worker sirve la caché anterior. Sube `VERSION` en `public/sw.js`; si estás desarrollando, recarga forzada o elimina el service worker desde las DevTools (Aplicación › Service Workers) / borra datos del sitio. |
| La PWA no ofrece instalarse | Debe servirse por `https://` o `http://localhost` (no por IP en HTTP), tener manifest + service worker activos y no estar ya instalada. En Chrome/Edge el icono de instalar aparece en la barra de direcciones. |
| No se puede desactivar SISTEMA | Es intencionado: SISTEMA es una app protegida (`PROTECTED_APPS` en `server/defaults.js` y validación en servidor). |
| `npm test` falla en el primer test | SQL Server no está disponible o las credenciales de `.env` no son correctas. Revisa `/api/health` con `npm start`. |

---

## Notas y limitaciones del prototipo

- **Sin autenticación ni multiusuario**: las preferencias son globales (una única fila) y las aplicaciones son compartidas por todos los navegadores que se conecten a la misma base. El «nombre de usuario» es solo un nombre visible del perfil.
- **Una sola app de producto (SISTEMA)**; la arquitectura y la tabla `dbo.apps` están listas para más apps (ver [Cómo añadir una aplicación nueva](#cómo-añadir-una-aplicación-nueva)).
- **SQL Server se usa con el usuario `sa`** por simplicidad de desarrollo; en producción crea un login con permisos mínimos sobre `DinamicOS`.
- **Electron** está integrado y verificado a nivel de código/sintaxis, pero no se ha añadido empaquetado ni se ha descargado el binario de Electron en este prototipo (`npm run desktop:install` es el paso previo).
- **Pruebas E2E de navegador**: la interfaz se validó de extremo a extremo con Playwright sobre Chrome (escritorio 1440×900 y móvil 390×844, tema claro/oscuro, arrastre/redimensionado, menús, centro de control, PWA, modo sin conexión y reconexión). Esa batería no forma parte del repositorio; `npm test` cubre la API y los recursos.
- **Papelera** y **actualizaciones** son funcionales dentro del alcance del prototipo (aviso de papelera vacía y comprobación de versión del service worker); no borran archivos ni descargan actualizaciones de un servidor remoto.
- Los fondos de pantalla y los iconos son recursos locales generados por `npm run assets`; si editas su SVG fuente, regenera los PNG con ese script.

---

**Dinamic OS 0.1.0** — escritorio, API y persistencia listos para crecer.
