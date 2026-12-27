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
