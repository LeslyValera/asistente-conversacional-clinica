const express = require("express");
const router = express.Router();

const appointmentsController = require("../controllers/appointments.controller");
const specialtiesController = require("../controllers/specialties.controller");
const { requireAuth, requireRole } = require("../middleware/auth.middleware");

const soloDueno = [requireAuth, requireRole("DUENO")];

router.get("/especialidades", requireAuth, appointmentsController.obtenerEspecialidades);
router.get("/especialidades/gestion", ...soloDueno, specialtiesController.listar);
router.post("/especialidades/gestion", ...soloDueno, specialtiesController.crear);
router.put("/especialidades/gestion/:id", ...soloDueno, specialtiesController.editar);
router.get("/especialidades/gestion/:id/impacto", ...soloDueno, specialtiesController.impacto);
router.patch("/especialidades/gestion/:id/inhabilitar", ...soloDueno, specialtiesController.inhabilitar);
router.patch("/especialidades/gestion/:id/rehabilitar", ...soloDueno, specialtiesController.rehabilitar);

module.exports = router;
