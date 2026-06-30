const pool = require("../config/database");
const reniecService = require("./reniecService");

const pacienteIdentidadService = {
  async buscarPacientesPorTelefono(telefono, executor = pool) {
    const result = await executor.query(
      `SELECT ct.dni_paciente, ct.es_titular, ct.parentesco,
              p.nombres, p.apellidos, p.es_menor_edad
       FROM Contactos_Telefonicos ct
       JOIN Pacientes p ON ct.dni_paciente = p.dni
       WHERE ct.telefono = $1
       ORDER BY ct.fecha_registro DESC`,
      [telefono],
    );
    return result.rows;
  },

  async vincularTelefono(
    telefono,
    dniPaciente,
    { esTitular = true, parentesco = null } = {},
    executor = pool,
  ) {
    await executor.query(
      `INSERT INTO Contactos_Telefonicos (telefono, dni_paciente, es_titular, parentesco)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (telefono, dni_paciente) DO UPDATE
         SET fecha_registro = CURRENT_TIMESTAMP`,
      [telefono, dniPaciente, esTitular, parentesco],
    );
  },

  async obtenerTelefonoMasReciente(dniPaciente, executor = pool) {
    const result = await executor.query(
      `SELECT telefono FROM Contactos_Telefonicos
       WHERE dni_paciente = $1
       ORDER BY fecha_registro DESC
       LIMIT 1`,
      [dniPaciente],
    );
    return result.rows[0]?.telefono || null;
  },

  async validarYClasificarPaciente(dni, executor = pool) {
    const local = await executor.query(
      "SELECT dni, nombres, apellidos, fecha_nacimiento, es_menor_edad, dni_apoderado FROM Pacientes WHERE dni = $1",
      [dni],
    );

    if (local.rows.length > 0) {
      const p = local.rows[0];
      return {
        existe: true,
        nuevo: false,
        nombres: p.nombres,
        apellidos: p.apellidos,
        esMenorEdad: p.es_menor_edad,
        dniApoderado: p.dni_apoderado,
        fechaNacimiento: p.fecha_nacimiento,
      };
    }

    const reniec = await reniecService.consultarDniExterno(dni);

    if (!reniec.success) {
      return { existe: false, nuevo: true, error: reniec.error };
    }

    return {
      existe: true,
      nuevo: true,
      nombres: reniec.nombres,
      apellidos: `${reniec.apellidoPaterno} ${reniec.apellidoMaterno}`.trim(),
      esMenorEdad: !reniec.esMayorDeEdad,
      fechaNacimiento: reniec.fechaNacimiento,
      dniApoderado: null,
    };
  },

  async registrarPaciente(
    { dni, nombres, apellidos, fechaNacimiento, esMenorEdad, dniApoderado },
    executor = pool,
  ) {
    if (esMenorEdad && !dniApoderado) {
      throw new Error(
        "Un paciente menor de edad requiere el DNI de un apoderado responsable.",
      );
    }

    await executor.query(
      `INSERT INTO Pacientes (dni, nombres, apellidos, fecha_nacimiento, es_menor_edad, dni_apoderado)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (dni) DO UPDATE SET
         nombres = EXCLUDED.nombres,
         apellidos = EXCLUDED.apellidos,
         es_menor_edad = EXCLUDED.es_menor_edad,
         dni_apoderado = COALESCE(EXCLUDED.dni_apoderado, Pacientes.dni_apoderado)`,
      [
        dni,
        nombres,
        apellidos,
        fechaNacimiento,
        esMenorEdad || false,
        dniApoderado || null,
      ],
    );
  },
};

module.exports = pacienteIdentidadService;
