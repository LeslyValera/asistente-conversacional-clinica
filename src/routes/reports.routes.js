const express = require("express");
const router = express.Router();

const appointmentsController = require("../controllers/appointments.controller");
const activityLogController = require("../controllers/activity-log.controller");
const { requireAuth, requireRole } = require("../middleware/auth.middleware");

router.get("/reportes", requireAuth, requireRole("DUENO", "DEVELOPER"), appointmentsController.obtenerReportes);
router.get("/bitacora/dueno", requireAuth, requireRole("DUENO"), activityLogController.resumenDueno);

module.exports = router;
