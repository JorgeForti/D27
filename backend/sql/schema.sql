-- ═══════════════════════════════════════════════════════════════
--  Dinamic OS · Esquema SQL Server
--  Se ejecuta en bloques separados por GO (ver backend/src/db.js).
-- ═══════════════════════════════════════════════════════════════

IF OBJECT_ID(N'dbo.system_settings', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.system_settings (
        id                  TINYINT         NOT NULL,
        appearance          NVARCHAR(10)    NOT NULL CONSTRAINT DF_settings_appearance DEFAULT N'auto',
        accent              NVARCHAR(16)    NOT NULL CONSTRAINT DF_settings_accent DEFAULT N'blue',
        wallpaper           NVARCHAR(24)    NOT NULL CONSTRAINT DF_settings_wallpaper DEFAULT N'sonoma',
        dock_size           NVARCHAR(10)    NOT NULL CONSTRAINT DF_settings_dock_size DEFAULT N'medium',
        dock_position       NVARCHAR(10)    NOT NULL CONSTRAINT DF_settings_dock_position DEFAULT N'bottom',
        dock_magnify        BIT             NOT NULL CONSTRAINT DF_settings_dock_magnify DEFAULT 0,
        dock_auto_hide      BIT             NOT NULL CONSTRAINT DF_settings_dock_auto_hide DEFAULT 0,
        reduce_motion       BIT             NOT NULL CONSTRAINT DF_settings_reduce_motion DEFAULT 0,
        reduce_transparency BIT             NOT NULL CONSTRAINT DF_settings_reduce_transparency DEFAULT 0,
        clock24             BIT             NOT NULL CONSTRAINT DF_settings_clock24 DEFAULT 1,
        show_seconds        BIT             NOT NULL CONSTRAINT DF_settings_show_seconds DEFAULT 0,
        user_name           NVARCHAR(80)    NOT NULL CONSTRAINT DF_settings_user_name DEFAULT N'Invitado',
        updated_at          DATETIME2(3)    NOT NULL CONSTRAINT DF_settings_updated_at DEFAULT SYSUTCDATETIME(),
        CONSTRAINT PK_system_settings PRIMARY KEY CLUSTERED (id),
        CONSTRAINT CK_system_settings_singleton CHECK (id = 1)
    );
END;
GO

IF OBJECT_ID(N'dbo.apps', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.apps (
        id              NVARCHAR(64)    NOT NULL,
        name            NVARCHAR(120)   NOT NULL,
        description     NVARCHAR(600)   NOT NULL CONSTRAINT DF_apps_description DEFAULT N'',
        icon            NVARCHAR(64)    NOT NULL,
        version         NVARCHAR(24)    NOT NULL CONSTRAINT DF_apps_version DEFAULT N'1.0.0',
        enabled         BIT             NOT NULL CONSTRAINT DF_apps_enabled DEFAULT 1,
        pinned_to_dock  BIT             NOT NULL CONSTRAINT DF_apps_pinned DEFAULT 1,
        auto_start      BIT             NOT NULL CONSTRAINT DF_apps_autostart DEFAULT 0,
        remember_window BIT             NOT NULL CONSTRAINT DF_apps_remember DEFAULT 1,
        default_width   INT             NOT NULL CONSTRAINT DF_apps_width DEFAULT 980,
        default_height  INT             NOT NULL CONSTRAINT DF_apps_height DEFAULT 650,
        min_width       INT             NOT NULL CONSTRAINT DF_apps_min_width DEFAULT 480,
        min_height      INT             NOT NULL CONSTRAINT DF_apps_min_height DEFAULT 360,
        allow_multiple  BIT             NOT NULL CONSTRAINT DF_apps_multiple DEFAULT 0,
        always_on_top   BIT             NOT NULL CONSTRAINT DF_apps_ontop DEFAULT 0,
        notifications   BIT             NOT NULL CONSTRAINT DF_apps_notifications DEFAULT 1,
        created_at      DATETIME2(3)    NOT NULL CONSTRAINT DF_apps_created DEFAULT SYSUTCDATETIME(),
        updated_at      DATETIME2(3)    NOT NULL CONSTRAINT DF_apps_updated DEFAULT SYSUTCDATETIME(),
        CONSTRAINT PK_apps PRIMARY KEY CLUSTERED (id)
    );
END;
GO

IF NOT EXISTS (SELECT 1 FROM dbo.system_settings WHERE id = 1)
BEGIN
    INSERT INTO dbo.system_settings (id) VALUES (1);
END;
GO

-- Primera aplicación de la plataforma: SISTEMA.
-- Para añadir una app nueva: inserta su fila aquí (o vía SQL) y registra su
-- definición en frontend/public/js/apps/index.js.
IF NOT EXISTS (SELECT 1 FROM dbo.apps WHERE id = N'sistema')
BEGIN
    INSERT INTO dbo.apps (
        id, name, description, icon, version,
        enabled, pinned_to_dock, auto_start, remember_window,
        default_width, default_height, min_width, min_height,
        allow_multiple, always_on_top, notifications
    )
    VALUES (
        N'sistema',
        N'Sistema',
        N'Configura la apariencia, el escritorio, el Dock y el funcionamiento de tus aplicaciones.',
        N'sistema',
        N'1.0.0',
        1, 1, 0, 1,
        980, 650, 760, 520,
        0, 0, 1
    );
END;
GO

-- Segunda aplicación: Charlas (mensajería interna entre usuarios y administración).
IF NOT EXISTS (SELECT 1 FROM dbo.apps WHERE id = N'charlas')
BEGIN
    INSERT INTO dbo.apps (
        id, name, description, icon, version,
        enabled, pinned_to_dock, auto_start, remember_window,
        default_width, default_height, min_width, min_height,
        allow_multiple, always_on_top, notifications
    )
    VALUES (
        N'charlas',
        N'Charlas',
        N'Mensajería interna para hablar con personas de tu empresa y con la administración de la plataforma.',
        N'charlas',
        N'1.0.0',
        1, 1, 0, 1,
        980, 660, 700, 480,
        0, 0, 1
    );
END;
GO

-- Tercera aplicación: Noticias (publicaciones de la administración de plataforma).
IF NOT EXISTS (SELECT 1 FROM dbo.apps WHERE id = N'noticias')
BEGIN
    INSERT INTO dbo.apps (
        id, name, description, icon, version,
        enabled, pinned_to_dock, auto_start, remember_window,
        default_width, default_height, min_width, min_height,
        allow_multiple, always_on_top, notifications
    )
    VALUES (
        N'noticias',
        N'Noticias',
        N'Publicaciones con texto e imágenes de la administración de la plataforma, visibles para todos los usuarios.',
        N'noticias',
        N'1.0.0',
        1, 1, 0, 1,
        900, 680, 640, 460,
        0, 0, 1
    );
END;
GO

-- Cuarta aplicación: Tareas (lista personal de tareas pendientes por usuario).
IF NOT EXISTS (SELECT 1 FROM dbo.apps WHERE id = N'tareas')
BEGIN
    INSERT INTO dbo.apps (
        id, name, description, icon, version,
        enabled, pinned_to_dock, auto_start, remember_window,
        default_width, default_height, min_width, min_height,
        allow_multiple, always_on_top, notifications
    )
    VALUES (
        N'tareas',
        N'Tareas',
        N'Lista personal de tareas pendientes con nombre, descripción y fecha; las concluidas quedan al final.',
        N'tareas',
        N'1.0.0',
        1, 1, 0, 1,
        860, 640, 540, 420,
        0, 0, 1
    );
END;
GO

-- ───────────────────────────── Empresas (plataforma multiempresa) ─────────────────────────────
-- Cada empresa registrada agrupa a sus usuarios. La cuenta administradora de
-- plataforma (sin empresa) es la única con company_id NULL.
IF OBJECT_ID(N'dbo.companies', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.companies (
        id           INT IDENTITY(1,1) NOT NULL,
        name         NVARCHAR(160)   NOT NULL,
        reference    NVARCHAR(40)    NOT NULL,
        address      NVARCHAR(240)   NOT NULL CONSTRAINT DF_companies_address DEFAULT N'',
        city         NVARCHAR(80)    NOT NULL CONSTRAINT DF_companies_city DEFAULT N'',
        region       NVARCHAR(80)    NOT NULL CONSTRAINT DF_companies_region DEFAULT N'',
        country      NVARCHAR(80)    NOT NULL CONSTRAINT DF_companies_country DEFAULT N'',
        website      NVARCHAR(240)   NOT NULL CONSTRAINT DF_companies_website DEFAULT N'',
        phone        NVARCHAR(40)    NOT NULL CONSTRAINT DF_companies_phone DEFAULT N'',
        email        NVARCHAR(120)   NOT NULL CONSTRAINT DF_companies_email DEFAULT N'',
        tax_id       NVARCHAR(40)    NOT NULL,
        general_info NVARCHAR(1000)  NOT NULL CONSTRAINT DF_companies_info DEFAULT N'',
        active       BIT             NOT NULL CONSTRAINT DF_companies_active DEFAULT 1,
        created_at   DATETIME2(3)    NOT NULL CONSTRAINT DF_companies_created DEFAULT SYSUTCDATETIME(),
        updated_at   DATETIME2(3)    NOT NULL CONSTRAINT DF_companies_updated DEFAULT SYSUTCDATETIME(),
        CONSTRAINT PK_companies PRIMARY KEY CLUSTERED (id),
        CONSTRAINT UQ_companies_reference UNIQUE (reference),
        CONSTRAINT UQ_companies_tax_id UNIQUE (tax_id)
    );
END;
GO

-- Migración para bases creadas antes de añadir región y dirección web a empresas.
IF COL_LENGTH(N'dbo.companies', N'region') IS NULL
BEGIN
    ALTER TABLE dbo.companies ADD region NVARCHAR(80) NOT NULL CONSTRAINT DF_companies_region DEFAULT N'';
END;
GO

IF COL_LENGTH(N'dbo.companies', N'website') IS NULL
BEGIN
    ALTER TABLE dbo.companies ADD website NVARCHAR(240) NOT NULL CONSTRAINT DF_companies_website DEFAULT N'';
END;
GO

-- ───────────────────────────── Catálogo de accesos (permisos) ─────────────────────────────
-- La lista de accesos asignables vive en la base de datos. El backend siembra
-- los accesos iniciales desde defaults.js y después lee siempre esta tabla.
IF OBJECT_ID(N'dbo.permissions', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.permissions (
        id          NVARCHAR(64)    NOT NULL,
        label       NVARCHAR(120)   NOT NULL,
        description NVARCHAR(400)   NOT NULL CONSTRAINT DF_permissions_description DEFAULT N'',
        group_name  NVARCHAR(60)    NOT NULL CONSTRAINT DF_permissions_group DEFAULT N'',
        sort_order  INT             NOT NULL CONSTRAINT DF_permissions_order DEFAULT 0,
        active      BIT             NOT NULL CONSTRAINT DF_permissions_active DEFAULT 1,
        created_at  DATETIME2(3)    NOT NULL CONSTRAINT DF_permissions_created DEFAULT SYSUTCDATETIME(),
        updated_at  DATETIME2(3)    NOT NULL CONSTRAINT DF_permissions_updated DEFAULT SYSUTCDATETIME(),
        CONSTRAINT PK_permissions PRIMARY KEY CLUSTERED (id)
    );
END;
GO

-- ───────────────────────────── Usuarios, accesos y sesiones ─────────────────────────────
-- Las cuentas nunca guardan la clave en claro: solo el hash scrypt (backend/src/security.js).
-- Los administradores (is_admin = 1) tienen siempre todos los accesos del catálogo;
-- el resto recibe los permisos concedidos en dbo.user_permissions.
IF OBJECT_ID(N'dbo.users', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.users (
        id            INT IDENTITY(1,1) NOT NULL,
        username      NVARCHAR(24)    NOT NULL,
        display_name  NVARCHAR(60)    NOT NULL,
        email         NVARCHAR(120)   NOT NULL CONSTRAINT DF_users_email DEFAULT N'',
        phone         NVARCHAR(40)    NOT NULL CONSTRAINT DF_users_phone DEFAULT N'',
        password_hash NVARCHAR(200)   NOT NULL,
        company_id    INT             NULL,
        is_admin      BIT             NOT NULL CONSTRAINT DF_users_admin DEFAULT 0,
        active        BIT             NOT NULL CONSTRAINT DF_users_active DEFAULT 1,
        last_login_at DATETIME2(3)    NULL,
        created_at    DATETIME2(3)    NOT NULL CONSTRAINT DF_users_created DEFAULT SYSUTCDATETIME(),
        updated_at    DATETIME2(3)    NOT NULL CONSTRAINT DF_users_updated DEFAULT SYSUTCDATETIME(),
        CONSTRAINT PK_users PRIMARY KEY CLUSTERED (id),
        CONSTRAINT UQ_users_username UNIQUE (username),
        CONSTRAINT FK_users_company FOREIGN KEY (company_id) REFERENCES dbo.companies(id)
    );
    CREATE INDEX IX_users_company ON dbo.users (company_id);
END;
GO

-- Migración para bases de datos creadas antes de la plataforma multiempresa.
IF COL_LENGTH(N'dbo.users', N'company_id') IS NULL
BEGIN
    ALTER TABLE dbo.users ADD company_id INT NULL;
END;
GO

IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = N'FK_users_company')
BEGIN
    ALTER TABLE dbo.users ADD CONSTRAINT FK_users_company FOREIGN KEY (company_id) REFERENCES dbo.companies(id);
END;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes WHERE name = N'IX_users_company' AND object_id = OBJECT_ID(N'dbo.users')
)
BEGIN
    CREATE INDEX IX_users_company ON dbo.users (company_id);
END;
GO

-- Migración para bases creadas antes de añadir correo y teléfono a usuarios.
IF COL_LENGTH(N'dbo.users', N'email') IS NULL
BEGIN
    ALTER TABLE dbo.users ADD email NVARCHAR(120) NOT NULL CONSTRAINT DF_users_email DEFAULT N'';
END;
GO

IF COL_LENGTH(N'dbo.users', N'phone') IS NULL
BEGIN
    ALTER TABLE dbo.users ADD phone NVARCHAR(40) NOT NULL CONSTRAINT DF_users_phone DEFAULT N'';
END;
GO

IF OBJECT_ID(N'dbo.user_permissions', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.user_permissions (
        user_id     INT             NOT NULL,
        permission  NVARCHAR(64)    NOT NULL,
        granted_at  DATETIME2(3)    NOT NULL CONSTRAINT DF_user_permissions_granted DEFAULT SYSUTCDATETIME(),
        CONSTRAINT PK_user_permissions PRIMARY KEY CLUSTERED (user_id, permission),
        CONSTRAINT FK_user_permissions_user FOREIGN KEY (user_id) REFERENCES dbo.users(id) ON DELETE CASCADE
    );
END;
GO

IF OBJECT_ID(N'dbo.user_sessions', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.user_sessions (
        id           BIGINT IDENTITY(1,1) NOT NULL,
        user_id      INT             NOT NULL,
        token_hash   CHAR(64)        NOT NULL,
        expires_at   DATETIME2(3)    NOT NULL,
        created_at   DATETIME2(3)    NOT NULL CONSTRAINT DF_user_sessions_created DEFAULT SYSUTCDATETIME(),
        last_seen_at DATETIME2(3)    NULL,
        CONSTRAINT PK_user_sessions PRIMARY KEY CLUSTERED (id),
        CONSTRAINT UQ_user_sessions_token UNIQUE (token_hash),
        CONSTRAINT FK_user_sessions_user FOREIGN KEY (user_id) REFERENCES dbo.users(id) ON DELETE CASCADE
    );
    CREATE INDEX IX_user_sessions_user ON dbo.user_sessions (user_id);
END;
GO

-- ───────────────────────────── Charlas (mensajería interna) ─────────────────────────────
-- Mensajes directos 1:1 entre cuentas. Cada mensaje puede llevar texto, una imagen
-- (máx. 2 MB, guardada en la propia fila) o ambas cosas. No hay borrado ni bloqueo.
-- Se guardan los nombres visibles como instantánea para conservar el historial si
-- una cuenta se elimina; por eso no hay claves foráneas hacia dbo.users.
IF OBJECT_ID(N'dbo.charlas_messages', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.charlas_messages (
        id             BIGINT IDENTITY(1,1) NOT NULL,
        sender_id      INT             NOT NULL,
        recipient_id   INT             NOT NULL,
        sender_name    NVARCHAR(120)   NOT NULL CONSTRAINT DF_charlas_sender_name DEFAULT N'',
        recipient_name NVARCHAR(120)   NOT NULL CONSTRAINT DF_charlas_recipient_name DEFAULT N'',
        body           NVARCHAR(2000)  NOT NULL CONSTRAINT DF_charlas_body DEFAULT N'',
        image_data     VARBINARY(MAX)  NULL,
        image_mime     NVARCHAR(40)    NULL,
        image_name     NVARCHAR(160)   NULL,
        image_size     INT             NULL,
        created_at     DATETIME2(3)    NOT NULL CONSTRAINT DF_charlas_created DEFAULT SYSUTCDATETIME(),
        read_at        DATETIME2(3)    NULL,
        CONSTRAINT PK_charlas_messages PRIMARY KEY CLUSTERED (id)
    );
    CREATE INDEX IX_charlas_pair ON dbo.charlas_messages (sender_id, recipient_id, created_at);
    CREATE INDEX IX_charlas_unread ON dbo.charlas_messages (recipient_id, read_at);
END;
GO

-- Migraciones para tablas creadas con versiones previas del esquema.
IF EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = N'FK_charlas_sender')
BEGIN
    ALTER TABLE dbo.charlas_messages DROP CONSTRAINT FK_charlas_sender;
END;
GO
IF EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = N'FK_charlas_recipient')
BEGIN
    ALTER TABLE dbo.charlas_messages DROP CONSTRAINT FK_charlas_recipient;
END;
GO
IF COL_LENGTH(N'dbo.charlas_messages', N'sender_name') IS NULL
BEGIN
    ALTER TABLE dbo.charlas_messages ADD sender_name NVARCHAR(120) NOT NULL CONSTRAINT DF_charlas_sender_name DEFAULT N'';
END;
GO
IF COL_LENGTH(N'dbo.charlas_messages', N'recipient_name') IS NULL
BEGIN
    ALTER TABLE dbo.charlas_messages ADD recipient_name NVARCHAR(120) NOT NULL CONSTRAINT DF_charlas_recipient_name DEFAULT N'';
END;
GO
IF NOT EXISTS (
    SELECT 1 FROM sys.indexes WHERE name = N'IX_charlas_pair' AND object_id = OBJECT_ID(N'dbo.charlas_messages')
)
BEGIN
    CREATE INDEX IX_charlas_pair ON dbo.charlas_messages (sender_id, recipient_id, created_at);
END;
GO
IF NOT EXISTS (
    SELECT 1 FROM sys.indexes WHERE name = N'IX_charlas_unread' AND object_id = OBJECT_ID(N'dbo.charlas_messages')
)
BEGIN
    CREATE INDEX IX_charlas_unread ON dbo.charlas_messages (recipient_id, read_at);
END;
GO

-- ───────────────────────────── Noticias (publicaciones de la plataforma) ─────────────────────────────
-- Solo la administración de plataforma publica. Cada noticia lleva título, texto
-- opcional y una imagen opcional (máx. 2 MB guardada en la propia fila). Todos los
-- usuarios autenticados pueden leerlas. Se guarda el nombre visible del autor como
-- instantánea para conservar el historial si la cuenta cambia.
IF OBJECT_ID(N'dbo.news', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.news (
        id           BIGINT IDENTITY(1,1) NOT NULL,
        author_id    INT             NOT NULL,
        author_name  NVARCHAR(120)   NOT NULL CONSTRAINT DF_news_author_name DEFAULT N'',
        title        NVARCHAR(140)   NOT NULL CONSTRAINT DF_news_title DEFAULT N'',
        body         NVARCHAR(4000)  NOT NULL CONSTRAINT DF_news_body DEFAULT N'',
        image_data   VARBINARY(MAX)  NULL,
        image_mime   NVARCHAR(40)    NULL,
        image_name   NVARCHAR(160)   NULL,
        image_size   INT             NULL,
        created_at   DATETIME2(3)    NOT NULL CONSTRAINT DF_news_created DEFAULT SYSUTCDATETIME(),
        CONSTRAINT PK_news PRIMARY KEY CLUSTERED (id)
    );
    CREATE INDEX IX_news_created ON dbo.news (created_at DESC, id DESC);
END;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes WHERE name = N'IX_news_created' AND object_id = OBJECT_ID(N'dbo.news')
)
BEGIN
    CREATE INDEX IX_news_created ON dbo.news (created_at DESC, id DESC);
END;
GO

-- ───────────────────────────── Tareas (lista personal por usuario) ─────────────────────────────
-- Cada tarea pertenece a un único usuario y guarda nombre, descripción, fecha
-- (AAAA-MM-DD) y si está concluida. Al eliminar la cuenta se eliminan sus tareas.
IF OBJECT_ID(N'dbo.tasks', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.tasks (
        id           BIGINT IDENTITY(1,1) NOT NULL,
        user_id      INT             NOT NULL,
        title        NVARCHAR(140)   NOT NULL CONSTRAINT DF_tasks_title DEFAULT N'',
        description  NVARCHAR(1000)  NOT NULL CONSTRAINT DF_tasks_description DEFAULT N'',
        due_date     DATE            NOT NULL,
        completed    BIT             NOT NULL CONSTRAINT DF_tasks_completed DEFAULT 0,
        completed_at DATETIME2(3)    NULL,
        created_at   DATETIME2(3)    NOT NULL CONSTRAINT DF_tasks_created DEFAULT SYSUTCDATETIME(),
        updated_at   DATETIME2(3)    NOT NULL CONSTRAINT DF_tasks_updated DEFAULT SYSUTCDATETIME(),
        CONSTRAINT PK_tasks PRIMARY KEY CLUSTERED (id),
        CONSTRAINT FK_tasks_user FOREIGN KEY (user_id) REFERENCES dbo.users(id) ON DELETE CASCADE
    );
    CREATE INDEX IX_tasks_user ON dbo.tasks (user_id, completed, due_date);
END;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes WHERE name = N'IX_tasks_user' AND object_id = OBJECT_ID(N'dbo.tasks')
)
BEGIN
    CREATE INDEX IX_tasks_user ON dbo.tasks (user_id, completed, due_date);
END;
GO

-- ───────────────────────────── Arranque automático ─────────────────────────────
-- Migración única: la aplicación que arranca automáticamente al entrar a la
-- plataforma es Tareas y no Sistema. La marca evita volver a imponerlo si la
-- administración lo cambia después desde SISTEMA › Aplicaciones.
IF OBJECT_ID(N'dbo.schema_migrations', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.schema_migrations (
        id         NVARCHAR(100) NOT NULL,
        applied_at DATETIME2(3)  NOT NULL CONSTRAINT DF_schema_migrations_applied DEFAULT SYSUTCDATETIME(),
        CONSTRAINT PK_schema_migrations PRIMARY KEY CLUSTERED (id)
    );
END;
GO

IF NOT EXISTS (SELECT 1 FROM dbo.schema_migrations WHERE id = N'20261230-autostart-tareas')
BEGIN
    UPDATE dbo.apps
    SET auto_start = CASE WHEN id = N'tareas' THEN 1 ELSE 0 END,
        updated_at = SYSUTCDATETIME()
    WHERE id IN (N'sistema', N'tareas');
    INSERT INTO dbo.schema_migrations (id) VALUES (N'20261230-autostart-tareas');
END;
GO

-- ───────────────────────────── Sin aplicaciones de arranque automático ─────────────────────────────
-- Migración única: al entrar a la plataforma no se abre ninguna aplicación por
-- defecto. La marca evita volver a imponerlo si luego se activa a mano.
IF NOT EXISTS (SELECT 1 FROM dbo.schema_migrations WHERE id = N'20261231-autostart-none')
BEGIN
    UPDATE dbo.apps
    SET auto_start = 0, updated_at = SYSUTCDATETIME()
    WHERE auto_start = 1;
    INSERT INTO dbo.schema_migrations (id) VALUES (N'20261231-autostart-none');
END;
GO

-- ───────────────────────────── Zoom del Dock apagado por defecto ─────────────────────────────
-- Migración única: la ampliación de iconos al pasar el cursor queda apagada
-- de fábrica. La marca evita volver a imponerlo si luego se activa a mano.
IF EXISTS (
    SELECT 1
    FROM sys.default_constraints dc
    JOIN sys.columns c ON c.object_id = dc.parent_object_id AND c.column_id = dc.parent_column_id
    WHERE dc.parent_object_id = OBJECT_ID(N'dbo.system_settings')
      AND c.name = N'dock_magnify'
      AND dc.definition NOT IN (N'((0))', N'(0)')
)
BEGIN
    DECLARE @dock_magnify_default sysname;
    DECLARE @dock_magnify_sql NVARCHAR(400);
    SELECT @dock_magnify_default = dc.name
    FROM sys.default_constraints dc
    JOIN sys.columns c ON c.object_id = dc.parent_object_id AND c.column_id = dc.parent_column_id
    WHERE dc.parent_object_id = OBJECT_ID(N'dbo.system_settings')
      AND c.name = N'dock_magnify';
    SET @dock_magnify_sql =
        N'ALTER TABLE dbo.system_settings DROP CONSTRAINT ' + QUOTENAME(@dock_magnify_default);
    EXEC sp_executesql @dock_magnify_sql;
    ALTER TABLE dbo.system_settings
        ADD CONSTRAINT DF_settings_dock_magnify DEFAULT 0 FOR dock_magnify;
END;
GO

IF NOT EXISTS (SELECT 1 FROM dbo.schema_migrations WHERE id = N'20261230-dock-magnify-off')
BEGIN
    UPDATE dbo.system_settings
    SET dock_magnify = 0, updated_at = SYSUTCDATETIME()
    WHERE id = 1;
    INSERT INTO dbo.schema_migrations (id) VALUES (N'20261230-dock-magnify-off');
END;
GO
