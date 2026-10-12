const auditLogsRepository = require("../repositories/audit-logs.repository");

const auditoriaService = {
  async registrar(db, { tipo, usuario = null, dni = null, idCita = null, mensaje, estadoAnterior = null, estadoNuevo = null, estadoHttp = 200 }) {
    await auditLogsRepository.registrar(
      { tipo, idUsuario: usuario?.id || null, dni, idCita, mensaje, estadoAnterior, estadoNuevo, estadoHttp },
      db || undefined,
    );
  },
};

module.exports = auditoriaService;
