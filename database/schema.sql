CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE Usuarios (
    id              SERIAL PRIMARY KEY,
    nombre_completo VARCHAR(150) NOT NULL,
    email           VARCHAR(150) UNIQUE NOT NULL,
    password_hash   VARCHAR(255) NOT NULL,
    rol             VARCHAR(20) NOT NULL,

    activo            BOOLEAN DEFAULT TRUE,
    intentos_fallidos INTEGER DEFAULT 0,
    bloqueado_hasta   TIMESTAMP,
    fecha_creacion    TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT chk_rol_usuario CHECK (rol IN (
        'DEVELOPER',
        'SECRETARIA',
        'ADMINISTRACION',
        'DUENO'
    ))
);

CREATE TABLE Sesiones_Refresh (
    id              SERIAL PRIMARY KEY,
    id_usuario      INTEGER REFERENCES Usuarios(id) ON DELETE CASCADE,
    refresh_token   VARCHAR(255) UNIQUE NOT NULL,
    fecha_expiracion TIMESTAMP NOT NULL,
    fecha_creacion  TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE Especialidades (
    id                  SERIAL PRIMARY KEY,
    nombre_especialidad VARCHAR(100) UNIQUE NOT NULL,
    tarifa_base         DECIMAL(10,2) NOT NULL DEFAULT 150.00
);


CREATE TABLE Medicos (
    id              SERIAL PRIMARY KEY,
    id_especialidad INTEGER NOT NULL REFERENCES Especialidades(id),
    nombres         VARCHAR(100) NOT NULL,
    apellidos       VARCHAR(100) NOT NULL,
    regimen_medico  VARCHAR(20) NOT NULL DEFAULT 'FIJO',
    activo          BOOLEAN DEFAULT TRUE,

    CONSTRAINT chk_regimen_medico CHECK (regimen_medico IN ('FIJO', 'REQUERIMIENTO'))
);


CREATE TABLE Horarios_Medicos (
    id              SERIAL PRIMARY KEY,
    id_medico       INTEGER NOT NULL REFERENCES Medicos(id) ON DELETE CASCADE,
    dia_semana      SMALLINT NOT NULL,
    hora_inicio     TIME NOT NULL,
    hora_fin        TIME NOT NULL,
    estado_bloque   VARCHAR(20) DEFAULT 'DISPONIBLE',

    CONSTRAINT chk_dia_semana CHECK (dia_semana BETWEEN 0 AND 6),
    CONSTRAINT chk_estado_bloque CHECK (estado_bloque IN ('DISPONIBLE', 'BLOQUEADO'))
);

CREATE TABLE Pacientes (
    dni             VARCHAR(8) PRIMARY KEY,
    nombres         VARCHAR(100) NOT NULL,
    apellidos       VARCHAR(100) NOT NULL,
    nombre_completo VARCHAR(201) GENERATED ALWAYS AS (nombres || ' ' || apellidos) STORED,
    fecha_nacimiento DATE NOT NULL,
    es_menor_edad   BOOLEAN DEFAULT FALSE,
    dni_apoderado   VARCHAR(8) REFERENCES Pacientes(dni),
    fuente_registro VARCHAR(20) DEFAULT 'WHATSAPP',
    fecha_registro  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT chk_fuente_registro CHECK (fuente_registro IN ('WHATSAPP', 'VOZ', 'MANUAL'))
);

CREATE TABLE Contactos_Telefonicos (
    id              SERIAL PRIMARY KEY,
    telefono        VARCHAR(20) NOT NULL,
    dni_paciente    VARCHAR(8) NOT NULL REFERENCES Pacientes(dni) ON DELETE CASCADE,
    es_titular      BOOLEAN DEFAULT TRUE,
    parentesco      VARCHAR(30),
    fecha_registro  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT uq_telefono_paciente UNIQUE (telefono, dni_paciente)
);

CREATE INDEX idx_contactos_telefono ON Contactos_Telefonicos(telefono);

CREATE TABLE Citas (
    id                   SERIAL PRIMARY KEY,
    dni_paciente         VARCHAR(8) NOT NULL REFERENCES Pacientes(dni),
    id_especialidad      INTEGER REFERENCES Especialidades(id),
    id_medico            INTEGER REFERENCES Medicos(id),
    servicio_soat        VARCHAR(100),

    tipo_paciente        VARCHAR(20) NOT NULL,
    preferencia_horaria  VARCHAR(20) DEFAULT 'No especificado',

    numero_poliza        VARCHAR(50),
    placa_vehiculo       VARCHAR(20),
    compania_seguro      VARCHAR(100),
    fecha_orden_medica   DATE,
    numero_autorizacion  VARCHAR(50),
    aprobado_por         INTEGER REFERENCES Usuarios(id),

    canal_pago              VARCHAR(20),
    pago_confirmado          BOOLEAN DEFAULT FALSE,
    pago_confirmado_por      INTEGER REFERENCES Usuarios(id),
    pago_confirmado_fecha    TIMESTAMP,
    fecha_limite_pago        TIMESTAMP, 

    fecha_cita           DATE,
    hora_inicio_cita      TIME,
    hora_fin_cita         TIME,
    observaciones         TEXT,
    coordinado_por        INTEGER REFERENCES Usuarios(id),
    tarifa_aplicada       DECIMAL(10,2),

    eliminado            BOOLEAN DEFAULT FALSE,
    eliminado_por        INTEGER REFERENCES Usuarios(id),
    eliminado_fecha      TIMESTAMP,
    motivo_eliminacion   TEXT,

    id_cita_madre        INTEGER REFERENCES Citas(id),

    estado_cita          VARCHAR(35) NOT NULL DEFAULT 'PENDIENTE_COORDINACION',

    fecha_registro       TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    fecha_actualizacion  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT chk_tipo_paciente CHECK (tipo_paciente IN ('Particular', 'Seguro SOAT')),
    CONSTRAINT chk_canal_pago CHECK (canal_pago IS NULL OR canal_pago IN ('presencial', 'digital')),

    CONSTRAINT chk_estado_cita CHECK (estado_cita IN (
        'PENDIENTE_COORDINACION', 
        'PENDIENTE_CARTA',  
        'PENDIENTE_APROBACION_CARTA', 
        'PENDIENTE_ELECCION_PAGO', 
        'ALERTA_SLA',  
        'PENDIENTE_PAGO', 
        'PAGO_EXPIRADO',
        'CITA_COORDINADA',  
        'CONFIRMADA',  
        'NO_ASISTIO',
        'CANCELADO' 
    )),

    CONSTRAINT chk_fecha_cita_no_pasada CHECK (fecha_cita IS NULL OR fecha_cita >= CURRENT_DATE)
);

CREATE INDEX idx_citas_dni ON Citas(dni_paciente);
CREATE INDEX idx_citas_estado ON Citas(estado_cita);
CREATE INDEX idx_citas_medico_fecha ON Citas(id_medico, fecha_cita, hora_inicio_cita);

CREATE OR REPLACE FUNCTION actualizar_fecha_citas()
RETURNS TRIGGER AS $$
BEGIN
    NEW.fecha_actualizacion = CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_citas_fecha_actualizacion
    BEFORE UPDATE ON Citas
    FOR EACH ROW
    EXECUTE FUNCTION actualizar_fecha_citas();


CREATE TABLE Logs_Auditoria (
    id              SERIAL PRIMARY KEY,
    tipo_evento     VARCHAR(50) NOT NULL,
    id_usuario      INTEGER REFERENCES Usuarios(id),
    dni_implicado   VARCHAR(8),
    id_cita         INTEGER REFERENCES Citas(id),
    mensaje_log     TEXT,
    estado_anterior VARCHAR(35),
    estado_nuevo    VARCHAR(35),
    estado_http     INTEGER,
    fecha_evento    TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_logs_dni ON Logs_Auditoria(dni_implicado);
CREATE INDEX idx_logs_fecha ON Logs_Auditoria(fecha_evento DESC);


CREATE TABLE Logs_WhatsApp (
    id              SERIAL PRIMARY KEY,
    telefono        VARCHAR(30) NOT NULL,
    direccion       VARCHAR(10) NOT NULL,
    mensaje         TEXT,
    paso_sesion     VARCHAR(50),
    tiempo_respuesta_ms INTEGER,
    fecha           TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_direccion CHECK (direccion IN ('IN', 'OUT'))
);

CREATE INDEX idx_logs_wa_telefono ON Logs_WhatsApp(telefono);
CREATE INDEX idx_logs_wa_fecha ON Logs_WhatsApp(fecha DESC);


CREATE TABLE Conocimiento_Vectorial (
    id                  SERIAL PRIMARY KEY,
    categoria           VARCHAR(30) NOT NULL,
    pregunta_tipo       TEXT,   
    chunk_contenido     TEXT NOT NULL,
    embedding           vector(768) NOT NULL,
    activo              BOOLEAN DEFAULT TRUE,
    fecha_actualizacion TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT chk_categoria_conocimiento CHECK (categoria IN (
        'PRECIOS', 'HORARIOS', 'UBICACION', 'SEGUROS',
        'ESPECIALIDADES', 'POLITICAS', 'GENERAL'
    ))
);

CREATE INDEX idx_conocimiento_embedding
    ON Conocimiento_Vectorial
    USING hnsw (embedding vector_cosine_ops);