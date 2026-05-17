CREATE TABLE Especialidades (
    id SERIAL PRIMARY KEY,
    nombre_especialidad VARCHAR(100) UNIQUE NOT NULL,
    tarifa_base NUMERIC(5,2) NOT NULL DEFAULT 150.00 -- Precio maestro actual de la clínica
);


CREATE TABLE Medicos (
    id SERIAL PRIMARY KEY,
    id_especialidad INT NOT NULL,
    nombres VARCHAR(100) NOT NULL,
    apellidos VARCHAR(100) NOT NULL,
    regimen_medico VARCHAR(30) NOT NULL,
    FOREIGN KEY (id_especialidad) REFERENCES Especialidades(id) ON DELETE RESTRICT,
    CONSTRAINT chk_regimen_medico CHECK (regimen_medico IN ('FIJO', 'REQUERIMIENTO'))
);


CREATE TABLE Horarios_Medicos (
    id SERIAL PRIMARY KEY,
    id_medico INT NOT NULL,
    dia_semana VARCHAR(20) NOT NULL,
    hora_inicio TIME NOT NULL,   
    hora_fin TIME NOT NULL,   
    estado_bloque VARCHAR(20) NOT NULL DEFAULT 'DISPONIBLE',
    
    FOREIGN KEY (id_medico) REFERENCES Medicos(id) ON DELETE CASCADE,
    CONSTRAINT chk_dia_semana CHECK (dia_semana IN (
        'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'
    )),
    CONSTRAINT chk_estado_bloque CHECK (estado_bloque IN ('DISPONIBLE', 'OCUPADO'))
);

CREATE TABLE Pacientes (
    id SERIAL PRIMARY KEY,
    dni VARCHAR(8) UNIQUE NOT NULL,
    nombres VARCHAR(100) NOT NULL,
    apellidos VARCHAR(100) NOT NULL,
    fecha_nacimiento DATE NOT NULL,
    fecha_ingreso TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Índice estratégico para mitigar la latencia de identificación del Agente de Voz (<2s)
CREATE INDEX idx_pacientes_dni ON Pacientes(dni);

CREATE TABLE Citas (
    id SERIAL PRIMARY KEY,
    dni_paciente VARCHAR(8) NOT NULL,
    id_medico INT NOT NULL,
    tipo_paciente VARCHAR(20) NOT NULL,  
    fecha_cita DATE NOT NULL,   
    hora_inicio_cita TIME NOT NULL,  
    hora_fin_cita TIME NOT NULL,   
    dias_para_control INT DEFAULT 0,  
    tarifa_aplicada NUMERIC(5,2) NOT NULL, 
    estado_cita VARCHAR(30) NOT NULL,
    fecha_registro TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    
    FOREIGN KEY (dni_paciente) REFERENCES Pacientes(dni) ON DELETE CASCADE,
    FOREIGN KEY (id_medico) REFERENCES Medicos(id) ON DELETE RESTRICT,
    
    CONSTRAINT chk_tipo_paciente CHECK (tipo_paciente IN ('Particular', 'Seguro SOAT')),
    CONSTRAINT chk_estado_cita CHECK (estado_cita IN (
        'PRE_AGENDADA', 'PENDIENTE_COORDINACION', 'PENDIENTE_CARTA', 'ALERTA_SLA', 'CONFIRMADA', 'INASISTENCIA'
    )) --
);

-- Índice para acelerar búsquedas de agendas por fechas específicas durante la llamada de la IA
CREATE INDEX idx_citas_fecha_hora ON Citas(fecha_cita, hora_inicio_cita);


-- TABLA AUXILIAR DUMMY
CREATE TABLE Seguros_Validacion (
    id SERIAL PRIMARY KEY,
    dni_remoto VARCHAR(8) UNIQUE NOT NULL,
    compania_seguro VARCHAR(100) NOT NULL, 
    estado_poliza VARCHAR(20) NOT NULL,
    CONSTRAINT chk_estado_poliza CHECK (estado_poliza IN ('ACTIVO', 'INACTIVO'))
);

-- Índice de consulta remota externa
CREATE INDEX idx_seguros_dni_remoto ON Seguros_Validacion(dni_remoto);