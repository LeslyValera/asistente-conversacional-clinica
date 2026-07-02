
ALTER TABLE Citas ADD COLUMN IF NOT EXISTS placa_vehiculo VARCHAR(20);
ALTER TABLE Citas ADD COLUMN IF NOT EXISTS fecha_orden_medica DATE;

UPDATE Citas SET tipo_paciente = 'Seguro SOAT' WHERE tipo_paciente = 'Seguro';

ALTER TABLE Citas DROP CONSTRAINT IF EXISTS chk_tipo_paciente;
ALTER TABLE Citas ADD CONSTRAINT chk_tipo_paciente CHECK (tipo_paciente IN ('Particular', 'Seguro SOAT'));
