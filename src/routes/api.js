const express = require("express");
const router = express.Router();

const pacientesController  = require("../controllers/pacientesController");
const citasController      = require("../controllers/citasController");
const whatsappController   = require("../controllers/whatsappController");
const pagosController      = require("../controllers/pagosController");
const usuariosController   = require("../controllers/usuariosController");

const { requireAuth, requireRole } = require("../middleware/authMiddleware");

router.post("/whatsapp", whatsappController.recibirMensaje);
router.post("/webhook-pago", pagosController.recibirWebhook);
router.get("/webhook-pago", pagosController.recibirWebhook);

router.post("/registrar-paciente-cita", citasController.registrarPacienteCita);
router.post("/validar-paciente", pacientesController.validarPaciente);

router.get("/citas", requireAuth, citasController.obtenerCitas);
router.get("/medicos", requireAuth, citasController.obtenerMedicos);
router.get("/especialidades", requireAuth, citasController.obtenerEspecialidades);
router.post(
  "/citas/registrar-manual",
  requireAuth,
  requireRole("SECRETARIA", "DEVELOPER"),
  citasController.registrarCitaManual
);
router.get("/logs-auditoria", requireAuth, requireRole("DEVELOPER"), citasController.obtenerLogs);
router.get("/reportes", requireAuth, requireRole("DUENO", "DEVELOPER"), citasController.obtenerReportes);

router.patch(
  "/citas/:id/coordinar",
  requireAuth,
  requireRole("SECRETARIA", "DEVELOPER"),
  citasController.coordinarCita
);

router.patch(
  "/citas/:id/marcar-atendido",
  requireAuth,
  requireRole("SECRETARIA", "DEVELOPER"),
  citasController.marcarAtendido
);

router.patch(
  "/citas/:id/marcar-no-asistio",
  requireAuth,
  requireRole("SECRETARIA", "DEVELOPER"),
  citasController.marcarNoAsistio
);

router.patch(
  "/citas/:id/confirmar-pago-presencial",
  requireAuth,
  requireRole("SECRETARIA", "DEVELOPER"),
  citasController.confirmarPagoPresencial
);

router.patch(
  "/citas/:id/aprobar-carta",
  requireAuth,
  requireRole("ADMINISTRACION", "DEVELOPER"),
  citasController.aprobarCartaSeguro
);

router.patch(
  "/citas/:id/rechazar-carta",
  requireAuth,
  requireRole("ADMINISTRACION", "DEVELOPER"),
  citasController.rechazarCartaSeguro
);

router.put(
  "/citas/:id",
  requireAuth,
  requireRole("SECRETARIA", "ADMINISTRACION", "DEVELOPER"),
  citasController.editarCita
);

router.delete(
  "/citas/:id",
  requireAuth,
  requireRole("SECRETARIA", "ADMINISTRACION", "DEVELOPER"),
  citasController.eliminarCita
);

router.get("/usuarios", requireAuth, requireRole("DUENO", "DEVELOPER"), usuariosController.listar);
router.post("/usuarios", requireAuth, requireRole("DUENO", "DEVELOPER"), usuariosController.crear);
router.put("/usuarios/:id", requireAuth, requireRole("DUENO", "DEVELOPER"), usuariosController.editar);
router.delete("/usuarios/:id", requireAuth, requireRole("DUENO", "DEVELOPER"), usuariosController.eliminar);
router.patch("/usuarios/:id/reset-password", requireAuth, requireRole("DUENO", "DEVELOPER"), usuariosController.resetPassword);

router.get("/whatsapp-metrics", requireAuth, requireRole("DEVELOPER"), async (req, res) => {
  const pool = require("../config/database");
  try {
    const [resumen, porNumero, recientes, tiemposHora] = await Promise.all([
      pool.query(`SELECT
        COUNT(*) FILTER (WHERE direccion = 'IN') AS total_in,
        COUNT(*) FILTER (WHERE direccion = 'OUT') AS total_out,
        ROUND(AVG(tiempo_respuesta_ms) FILTER (WHERE tiempo_respuesta_ms IS NOT NULL)) AS avg_response_ms,
        MAX(tiempo_respuesta_ms) AS max_response_ms,
        COUNT(DISTINCT telefono) AS numeros_unicos,
        COUNT(*) FILTER (WHERE fecha > NOW() - INTERVAL '24 hours') AS mensajes_24h
       FROM Logs_WhatsApp`),

      pool.query(`SELECT telefono,
        COUNT(*) FILTER (WHERE direccion = 'IN') AS msgs_in,
        COUNT(*) FILTER (WHERE direccion = 'OUT') AS msgs_out,
        ROUND(AVG(tiempo_respuesta_ms) FILTER (WHERE tiempo_respuesta_ms IS NOT NULL)) AS avg_ms,
        MIN(fecha) AS primera_interaccion,
        MAX(fecha) AS ultima_interaccion
       FROM Logs_WhatsApp GROUP BY telefono ORDER BY ultima_interaccion DESC LIMIT 50`),

      pool.query(`SELECT * FROM Logs_WhatsApp ORDER BY fecha DESC LIMIT 100`),

      pool.query(`SELECT
        EXTRACT(HOUR FROM fecha) AS hora,
        COUNT(*) AS total
       FROM Logs_WhatsApp WHERE direccion = 'IN'
       GROUP BY hora ORDER BY hora`)
    ]);

    res.json({
      resumen: resumen.rows[0],
      porNumero: porNumero.rows,
      recientes: recientes.rows,
      tiemposHora: tiemposHora.rows
    });
  } catch (err) {
    console.error("[WhatsApp Metrics] Error:", err.message);
    res.status(500).json({ error: "Error obteniendo métricas de WhatsApp" });
  }
});

router.patch("/perfil/cambiar-password", requireAuth, usuariosController.cambiarPasswordPropia);
router.patch("/perfil/reemplazar-password-developer", requireAuth, requireRole("DEVELOPER"), usuariosController.reemplazarPasswordDeveloper);

module.exports = router;