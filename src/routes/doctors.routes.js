const express = require("express");
const router = express.Router();

const appointmentsController = require("../controllers/appointments.controller");
const doctorsController = require("../controllers/doctors.controller");
const { requireAuth, requireRole } = require("../middleware/auth.middleware");

const soloDueno = [requireAuth, requireRole("DUENO")];

router.get("/medicos", requireAuth, appointmentsController.obtenerMedicos);
router.get("/medicos/gestion", ...soloDueno, doctorsController.listarGestion);
router.post("/medicos/gestion", ...soloDueno, doctorsController.crear);
router.put("/medicos/gestion/:id", ...soloDueno, doctorsController.editar);
router.get("/medicos/gestion/:id/citas-futuras", ...soloDueno, doctorsController.contarCitasFuturas);
router.patch("/medicos/gestion/:id/inhabilitar", ...soloDueno, doctorsController.inhabilitar);
router.patch("/medicos/gestion/:id/rehabilitar", ...soloDueno, doctorsController.rehabilitar);

module.exports = router;
