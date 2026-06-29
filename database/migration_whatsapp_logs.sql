CREATE TABLE IF NOT EXISTS Logs_WhatsApp (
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
