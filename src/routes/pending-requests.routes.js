const express = require("express");
const router = express.Router();

const pendingRequestsController = require("../controllers/pending-requests.controller");
const { requireAuth, requireRole } = require("../middleware/auth.middleware");

router.get(
  "/solicitudes-pendientes",
  requireAuth,
  requireRole("SECRETARIA", "DUENO", "DEVELOPER"),
  pendingRequestsController.listar,
);
router.patch(
  "/solicitudes-pendientes/:id",
  requireAuth,
  requireRole("SECRETARIA", "DEVELOPER"),
  pendingRequestsController.actualizar,
);

module.exports = router;
