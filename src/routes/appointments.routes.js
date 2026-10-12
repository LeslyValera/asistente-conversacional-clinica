const express = require("express");
const router = express.Router();

const appointmentsController = require("../controllers/appointments.controller");
const { requireAuth, requireRole } = require("../middleware/auth.middleware");

const secretaria = [requireAuth, requireRole("SECRETARIA", "DEVELOPER")];
const administracion = [requireAuth, requireRole("ADMINISTRACION", "DEVELOPER")];
const edicion = [requireAuth, requireRole("SECRETARIA", "ADMINISTRACION", "DEVELOPER")];

router.get("/citas", requireAuth, appointmentsController.obtenerCitas);
router.post("/citas/registrar-manual", ...secretaria, appointmentsController.registrarCitaManual);
router.patch("/citas/:id/coordinar", ...secretaria, appointmentsController.coordinarCita);
router.patch("/citas/:id/marcar-atendido", ...secretaria, appointmentsController.marcarAtendido);
router.patch("/citas/:id/marcar-no-asistio", ...secretaria, appointmentsController.marcarNoAsistio);
router.patch("/citas/:id/confirmar-pago-presencial", ...secretaria, appointmentsController.confirmarPagoPresencial);
router.patch("/citas/:id/aprobar-carta", ...administracion, appointmentsController.aprobarCartaSeguro);
router.patch("/citas/:id/rechazar-carta", ...administracion, appointmentsController.rechazarCartaSeguro);
router.put("/citas/:id", ...edicion, appointmentsController.editarCita);
router.delete("/citas/:id", ...edicion, appointmentsController.eliminarCita);

module.exports = router;
