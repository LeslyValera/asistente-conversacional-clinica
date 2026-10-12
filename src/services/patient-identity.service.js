const pacientesRepository = require("../repositories/patients.repository");
const reniecService = require("./reniec.service");

const pacienteIdentidadService = {
  async buscarPacientesPorTelefono(telefono, executor) {
    return pacientesRepository.buscarVinculadosATelefono(telefono, executor || undefined);
  },

  async vincularTelefono(telefono, dniPaciente, { esTitular = true, parentesco = null } = {}, executor) {
    await pacientesRepository.vincularTelefono({ telefono, dni: dniPaciente, esTitular, parentesco }, executor || undefined);
  },

  async obtenerTelefonoMasReciente(dniPaciente, executor) {
    return pacientesRepository.obtenerTelefonoMasReciente(dniPaciente, executor || undefined);
  },

  async validarYClasificarPaciente(dni, executor) {
    const p = await pacientesRepository.buscarPorDni(dni, executor || undefined);

    if (p) {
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
      return { existe: false, nuevo: true, error: reniec.error, fallaServicio: reniec.fallaServicio, codigo: reniec.codigo };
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

  async registrarPaciente({ dni, nombres, apellidos, fechaNacimiento, esMenorEdad, dniApoderado }, executor) {
    if (esMenorEdad && !dniApoderado) {
      throw new Error(
        "Un paciente menor de edad requiere el DNI de un apoderado responsable.",
      );
    }

    await pacientesRepository.guardar(
      { dni, nombres, apellidos, fechaNacimiento, esMenorEdad, dniApoderado },
      executor || undefined,
    );
  },
};

module.exports = pacienteIdentidadService;
