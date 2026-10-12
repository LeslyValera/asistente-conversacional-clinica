const pool = require("../config/database");

const patientsRepository = {
  async buscarPorDni(dni, db = pool) {
    const r = await db.query(
      "SELECT dni, nombres, apellidos, fecha_nacimiento, es_menor_edad, dni_apoderado FROM Pacientes WHERE dni = $1",
      [dni],
    );
    return r.rows[0] || null;
  },

  async existe(dni, db = pool) {
    const r = await db.query("SELECT 1 FROM Pacientes WHERE dni = $1", [dni]);
    return r.rows.length > 0;
  },

  async guardar({ dni, nombres, apellidos, fechaNacimiento, esMenorEdad, dniApoderado }, db = pool) {
    await db.query(
      `INSERT INTO Pacientes (dni, nombres, apellidos, fecha_nacimiento, es_menor_edad, dni_apoderado)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (dni) DO UPDATE SET
         nombres = EXCLUDED.nombres,
         apellidos = EXCLUDED.apellidos,
         es_menor_edad = EXCLUDED.es_menor_edad,
         dni_apoderado = COALESCE(EXCLUDED.dni_apoderado, Pacientes.dni_apoderado)`,
      [dni, nombres, apellidos, fechaNacimiento, esMenorEdad || false, dniApoderado || null],
    );
  },

  async buscarVinculadosATelefono(telefono, db = pool) {
    const r = await db.query(
      `SELECT ct.dni_paciente, ct.es_titular, ct.parentesco,
              p.nombres, p.apellidos, p.es_menor_edad
       FROM Contactos_Telefonicos ct
       JOIN Pacientes p ON ct.dni_paciente = p.dni
       WHERE ct.telefono = $1
       ORDER BY ct.fecha_registro DESC`,
      [telefono],
    );
    return r.rows;
  },

  async vincularTelefono({ telefono, dni, esTitular, parentesco }, db = pool) {
    await db.query(
      `INSERT INTO Contactos_Telefonicos (telefono, dni_paciente, es_titular, parentesco)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (telefono, dni_paciente) DO UPDATE
         SET fecha_registro = CURRENT_TIMESTAMP`,
      [telefono, dni, esTitular, parentesco],
    );
  },

  async obtenerTelefonoMasReciente(dni, db = pool) {
    const r = await db.query(
      `SELECT telefono FROM Contactos_Telefonicos
       WHERE dni_paciente = $1
       ORDER BY fecha_registro DESC
       LIMIT 1`,
      [dni],
    );
    return r.rows[0]?.telefono || null;
  },
};

module.exports = patientsRepository;
