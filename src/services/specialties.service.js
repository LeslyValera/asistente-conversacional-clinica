const especialidadesRepository = require("../repositories/specialties.repository");

const TTL_MS = 60 * 1000;
let cache = { nombres: [], cargado: 0 };

function normalizar(texto) {
  return String(texto || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function formatFechaCorta(fechaISO) {
  const [a, m, d] = fechaISO.split("-");
  return `${d}/${m}/${a}`;
}

const especialidadesService = {
  normalizar,

  async refrescarSiVencido() {
    if (Date.now() - cache.cargado < TTL_MS) return;
    try {
      cache = { nombres: await especialidadesRepository.listarNombresActivos(), cargado: Date.now() };
    } catch (err) {
      console.error("[especialidadesService] Error cargando especialidades:", err.message);
    }
  },

  nombresActivos() {
    return cache.nombres;
  },

  invalidarCache() {
    cache.cargado = 0;
  },

  async obtenerParaNuevaCita(executor, nombre) {
    const especialidad = await especialidadesRepository.buscarPorNombre(nombre, executor || undefined);
    if (!especialidad) {
      throw new Error(`Especialidad '${nombre}' no existe en el catálogo.`);
    }
    if (!especialidad.activo) {
      throw new Error(`La especialidad '${nombre}' ya no está disponible para nuevas citas.`);
    }
    return especialidad;
  },

  async validarFechaAtencion(executor, idEspecialidad, fechaCita) {
    if (!idEspecialidad || !fechaCita) return null;
    const esp = await especialidadesRepository.obtenerCierre(idEspecialidad, executor || undefined);
    if (!esp || esp.activo || !esp.fecha_fin_atencion) return null;
    if (fechaCita > esp.fecha_fin_atencion) {
      return (
        `La especialidad ${esp.nombre_especialidad} está inhabilitada y solo atiende hasta el ` +
        `${formatFechaCorta(esp.fecha_fin_atencion)}. Elige una fecha anterior o cancela la cita.`
      );
    }
    return null;
  },
};

module.exports = especialidadesService;
