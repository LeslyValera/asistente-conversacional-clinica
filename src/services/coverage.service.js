const medicosRepository = require("../repositories/doctors.repository");
const solicitudesRepository = require("../repositories/pending-requests.repository");
const especialidadesRepository = require("../repositories/specialties.repository");

function nombreCompleto(nombres, apellidos) {
  return `${String(nombres || "").trim()} ${String(apellidos || "").trim()}`.replace(/\s+/g, " ").trim();
}

const coberturaService = {
  nombreCompleto,

  async medicosDe(nombreEspecialidad, executor) {
    const [medicos, especialidad] = await Promise.all([
      medicosRepository.listarActivosDeEspecialidad(nombreEspecialidad, executor || undefined),
      especialidadesRepository.buscarPorNombre(nombreEspecialidad, executor || undefined),
    ]);
    return {
      idEspecialidad: especialidad?.id ?? medicos[0]?.id_especialidad ?? null,
      medicos: medicos.map((m) => ({ id: m.id, nombre: nombreCompleto(m.nombres, m.apellidos) })),
    };
  },

  async registrarSolicitud({ dniPaciente, nombres, telefono, idEspecialidad, especialidadSolicitada, idSesion }, executor) {
    const id = await solicitudesRepository.crear(
      {
        dniPaciente,
        nombres: nombres || null,
        telefono,
        idEspecialidad: idEspecialidad || null,
        especialidadSolicitada: idEspecialidad ? null : especialidadSolicitada || null,
        idSesion: idSesion || null,
      },
      executor || undefined,
    );
    return { creada: id !== null, id };
  },
};

module.exports = coberturaService;
