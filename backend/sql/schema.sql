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
        dock_magnify        BIT             NOT NULL CONSTRAINT DF_settings_dock_magnify DEFAULT 1,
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
        1, 1, 1, 1,
        980, 650, 760, 520,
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
