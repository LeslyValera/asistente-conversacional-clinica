const express = require("express");
const router = express.Router();

const pacientesController = require("../controllers/pacientesController");
const citasController     = require("../controllers/citasController");
const whatsappController  = require("../controllers/whatsappController");
const pagosController     = require("../controllers/pagosController");

const { requireAuth, requireRole } = require("../middleware/authMiddleware");

router.post("/whatsapp", whatsappController.recibirMensaje);
router.post("/webhook-pago", pagosController.recibirWebhook);

router.post("/registrar-paciente-cita", citasController.registrarPacienteCita);
router.post("/validar-paciente", pacientesController.validarPaciente);

router.get("/citas", requireAuth, citasController.obtenerCitas);
router.get("/medicos", requireAuth, citasController.obtenerMedicos);
router.get("/logs-auditoria", requireAuth, requireRole("DEVELOPER"), citasController.obtenerLogs);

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

router.put(
  "/citas/:id",
  requireAuth,
  requireRole("SECRETARIA", "ADMINISTRACION", "DEVELOPER"),
  citasController.editarCita
);

router.delete(
  "/citas/:id",
  requireAuth,
  requireRole("DEVELOPER"),
  citasController.eliminarCita
);

module.exports = router;