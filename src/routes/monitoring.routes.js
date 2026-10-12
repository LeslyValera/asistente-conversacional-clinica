const express = require("express");
const router = express.Router();

const appointmentsController = require("../controllers/appointments.controller");
const monitoringController = require("../controllers/monitoring.controller");
const { requireAuth, requireRole } = require("../middleware/auth.middleware");

const soloDeveloper = [requireAuth, requireRole("DEVELOPER")];

router.get("/logs-auditoria", ...soloDeveloper, appointmentsController.obtenerLogs);
router.get("/whatsapp-metrics", ...soloDeveloper, monitoringController.obtenerMetricasWhatsapp);
router.get("/logs-sesiones", ...soloDeveloper, monitoringController.obtenerLogsSesiones);

module.exports = router;
