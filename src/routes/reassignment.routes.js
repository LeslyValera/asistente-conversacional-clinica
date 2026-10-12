const express = require("express");
const router = express.Router();

const doctorsController = require("../controllers/doctors.controller");
const { requireAuth, requireRole } = require("../middleware/auth.middleware");

const soloSecretaria = [requireAuth, requireRole("SECRETARIA")];

router.get("/reasignacion/medicos", ...soloSecretaria, doctorsController.listarMedicosReasignacion);
router.get("/reasignacion/afectadas", ...soloSecretaria, doctorsController.citasAfectadas);
router.post("/reasignacion/citas/:id/enviar", ...soloSecretaria, doctorsController.enviarAReasignacion);
router.post("/reasignacion/medicos/:id/enviar-todas", ...soloSecretaria, doctorsController.enviarTodasAReasignacion);
router.get("/reasignacion/pendientes", ...soloSecretaria, doctorsController.pendientesReasignacion);
router.patch("/reasignacion/citas/:id/asignar", ...soloSecretaria, doctorsController.asignarNuevoMedico);
router.post("/reasignacion/citas/:id/cancelar", ...soloSecretaria, doctorsController.cancelarPorClinica);

module.exports = router;
