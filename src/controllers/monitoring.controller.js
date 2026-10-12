const monitoringRepository = require("../repositories/monitoring.repository");

const monitoringController = {
  async obtenerMetricasWhatsapp(req, res) {
    try {
      const [resumen, porNumero, recientes, tiemposHora] = await Promise.all([
        monitoringRepository.resumenWhatsapp(),
        monitoringRepository.whatsappPorNumero(),
        monitoringRepository.mensajesRecientes(),
        monitoringRepository.mensajesPorHora(),
      ]);
      res.json({ resumen, porNumero, recientes, tiemposHora });
    } catch (err) {
      console.error("[WhatsApp Metrics] Error:", err.message);
      res.status(500).json({ error: "Error obteniendo métricas de WhatsApp" });
    }
  },

  async obtenerLogsSesiones(req, res) {
    const filtros = { desde: req.query.desde, hasta: req.query.hasta, estado: req.query.estado };
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 100, 1), 1000);
    const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);

    try {
      const [resumen, sesiones, pasosAbandono] = await Promise.all([
        monitoringRepository.resumenSesiones(filtros),
        monitoringRepository.listarSesiones(filtros, { limit, offset }),
        monitoringRepository.pasosDeAbandono(filtros),
      ]);
      res.json({
        resumen,
        sesiones,
        pasosAbandono,
        paginacion: { limit, offset, devueltos: sesiones.length },
      });
    } catch (err) {
      console.error("[Logs Sesiones] Error:", err.message);
      res.status(500).json({ error: "Error obteniendo la bitácora de sesiones" });
    }
  },
};

module.exports = monitoringController;
