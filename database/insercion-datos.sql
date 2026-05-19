
INSERT INTO Especialidades (nombre_especialidad, tarifa_base) VALUES 
('Anestesiología', 150.00),
('Cirugía Plástica', 150.00),
('Oftalmología', 150.00),
('Ginecología', 150.00),
('Pediatría', 150.00),
('Traumatología', 150.00),
('Gastroenterología', 150.00),
('Neurología', 150.00),
('Medicina Intensiva', 150.00),
('Emergenciología', 150.00);

INSERT INTO Medicos (id_especialidad, nombres, apellidos, regimen_medico) 
VALUES ((SELECT id FROM Especialidades WHERE nombre_especialidad = 'Anestesiología'), 'Francisco', 'Parra', 'REQUERIMIENTO');

INSERT INTO Medicos (id_especialidad, nombres, apellidos, regimen_medico) 
VALUES ((SELECT id FROM Especialidades WHERE nombre_especialidad = 'Cirugía Plástica'), 'Ricardo', 'Klein', 'REQUERIMIENTO');

INSERT INTO Medicos (id_especialidad, nombres, apellidos, regimen_medico) VALUES 
((SELECT id FROM Especialidades WHERE nombre_especialidad = 'Oftalmología'), 'Laura', 'Carmelino', 'REQUERIMIENTO'),
((SELECT id FROM Especialidades WHERE nombre_especialidad = 'Oftalmología'), 'Silvia', 'Ramírez', 'REQUERIMIENTO');

INSERT INTO Medicos (id_especialidad, nombres, apellidos, regimen_medico) VALUES 
((SELECT id FROM Especialidades WHERE nombre_especialidad = 'Ginecología'), 'Julio', 'Sánchez', 'REQUERIMIENTO'),
((SELECT id FROM Especialidades WHERE nombre_especialidad = 'Ginecología'), 'Elena', 'Sánchez', 'REQUERIMIENTO');

INSERT INTO Medicos (id_especialidad, nombres, apellidos, regimen_medico) VALUES 
((SELECT id FROM Especialidades WHERE nombre_especialidad = 'Pediatría'), 'Alberto', 'Pinillos', 'REQUERIMIENTO'),
((SELECT id FROM Especialidades WHERE nombre_especialidad = 'Pediatría'), 'Manuel', 'Plasencia', 'REQUERIMIENTO');

INSERT INTO Medicos (id_especialidad, nombres, apellidos, regimen_medico) VALUES 
((SELECT id FROM Especialidades WHERE nombre_especialidad = 'Traumatología'), 'Carlos', 'Rivera', 'REQUERIMIENTO'),
((SELECT id FROM Especialidades WHERE nombre_especialidad = 'Traumatología'), 'Jorge', 'Ochoa', 'REQUERIMIENTO'),
((SELECT id FROM Especialidades WHERE nombre_especialidad = 'Traumatología'), 'Luis', 'Ganoza', 'REQUERIMIENTO'),
((SELECT id FROM Especialidades WHERE nombre_especialidad = 'Traumatología'), 'Andrés', 'Pérez', 'REQUERIMIENTO');

INSERT INTO Medicos (id_especialidad, nombres, apellidos, regimen_medico) VALUES 
((SELECT id FROM Especialidades WHERE nombre_especialidad = 'Gastroenterología'), 'Juan', 'Quiroz', 'REQUERIMIENTO'),
((SELECT id FROM Especialidades WHERE nombre_especialidad = 'Gastroenterología'), 'Pedro', 'García', 'REQUERIMIENTO');

INSERT INTO Medicos (id_especialidad, nombres, apellidos, regimen_medico) 
VALUES ((SELECT id FROM Especialidades WHERE nombre_especialidad = 'Neurología'), 'Raúl', 'Jara', 'REQUERIMIENTO');

INSERT INTO Medicos (id_especialidad, nombres, apellidos, regimen_medico) VALUES 
((SELECT id FROM Especialidades WHERE nombre_especialidad = 'Medicina Intensiva'), 'César', 'Benites', 'REQUERIMIENTO'),
((SELECT id FROM Especialidades WHERE nombre_especialidad = 'Medicina Intensiva'), 'Diana', 'Tapia', 'REQUERIMIENTO');

INSERT INTO Medicos (id_especialidad, nombres, apellidos, regimen_medico) VALUES 
((SELECT id FROM Especialidades WHERE nombre_especialidad = 'Emergenciología'), 'Hugo', 'Roca', 'REQUERIMIENTO'),
((SELECT id FROM Especialidades WHERE nombre_especialidad = 'Emergenciología'), 'Sonia', 'Luján', 'REQUERIMIENTO');


INSERT INTO Seguros_Validacion (dni_remoto, compania_seguro, estado_poliza) VALUES 
('71111111', 'Rímac Seguros', 'ACTIVO'),   ('71111112', 'Pacífico Seguros', 'ACTIVO'),
('71111113', 'Mapfre SOAT', 'INACTIVO'),    ('71111114', 'La Positiva SOAT', 'ACTIVO'),
('71111115', 'Rímac Seguros', 'INACTIVO'),  ('71111116', 'Pacífico Seguros', 'ACTIVO'),
('71111117', 'Mapfre SOAT', 'ACTIVO'),    ('71111118', 'La Positiva SOAT', 'INACTIVO'),
('71111119', 'Rímac Seguros', 'ACTIVO'),   ('71111120', 'Pacífico Seguros', 'INACTIVO'),
('71111121', 'Mapfre SOAT', 'ACTIVO'),    ('71111122', 'La Positiva SOAT', 'ACTIVO'),
('71111123', 'Rímac Seguros', 'ACTIVO'),   ('71111124', 'Pacífico Seguros', 'ACTIVO'),
('71111125', 'Mapfre SOAT', 'INACTIVO'),    ('71111126', 'La Positiva SOAT', 'ACTIVO'),
('71111127', 'Rímac Seguros', 'INACTIVO'),  ('71111128', 'Pacífico Seguros', 'ACTIVO'),
('71111129', 'Mapfre SOAT', 'ACTIVO'),    ('71111130', 'La Positiva SOAT', 'INACTIVO'),
('71111131', 'Rímac Seguros', 'ACTIVO'),   ('71111132', 'Pacífico Seguros', 'INACTIVO'),
('71111133', 'Mapfre SOAT', 'ACTIVO'),    ('71111134', 'La Positiva SOAT', 'ACTIVO'),
('71111135', 'Rímac Seguros', 'ACTIVO'),   ('71111136', 'Pacífico Seguros', 'ACTIVO'),
('71111137', 'Mapfre SOAT', 'INACTIVO'),    ('71111138', 'La Positiva SOAT', 'ACTIVO'),
('71111139', 'Rímac Seguros', 'INACTIVO'),  ('71111140', 'Pacífico Seguros', 'ACTIVO'),
('71111141', 'Mapfre SOAT', 'ACTIVO'),    ('71111142', 'La Positiva SOAT', 'INACTIVO'),
('71111143', 'Rímac Seguros', 'ACTIVO'),   ('71111144', 'Pacífico Seguros', 'INACTIVO'),
('71111145', 'Mapfre SOAT', 'ACTIVO'),    ('71111146', 'La Positiva SOAT', 'ACTIVO'),
('71111147', 'Rímac Seguros', 'ACTIVO'),   ('71111148', 'Pacífico Seguros', 'ACTIVO'),
('71111149', 'Mapfre SOAT', 'INACTIVO'),    ('71111150', 'La Positiva SOAT', 'ACTIVO'),
('71111151', 'Rímac Seguros', 'INACTIVO'),  ('71111152', 'Pacífico Seguros', 'ACTIVO'),
('71111153', 'Mapfre SOAT', 'ACTIVO'),    ('71111154', 'La Positiva SOAT', 'INACTIVO'),
('71111155', 'Rímac Seguros', 'ACTIVO'),   ('71111156', 'Pacífico Seguros', 'INACTIVO'),
('71111157', 'Mapfre SOAT', 'ACTIVO'),    ('71111158', 'La Positiva SOAT', 'ACTIVO'),
('71111159', 'Rímac Seguros', 'ACTIVO'),   ('71111160', 'Pacífico Seguros', 'ACTIVO');