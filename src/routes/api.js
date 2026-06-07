const express = require("express");
const router = express.Router();

const pacientesController = require("../controllers/pacientesController");
const citasController = require("../controllers/citasController");

router.post("/validar-paciente", pacientesController.validarPaciente);
router.get("/validar-seguro/:dni", pacientesController.validarSeguro);

router.post("/registrar-paciente-cita", citasController.registrarPacienteCita);
router.get("/citas", citasController.obtenerCitas);
router.patch("/citas/:id", citasController.actualizarCita);

router.get("/medicos", citasController.obtenerMedicos);
router.get("/logs-auditoria", citasController.obtenerLogs);

module.exports = router;