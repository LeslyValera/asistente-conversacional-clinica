const express = require("express");
const router = express.Router();

const appointmentsController = require("../controllers/appointments.controller");
const patientsController = require("../controllers/patients.controller");

router.post("/registrar-paciente-cita", appointmentsController.registrarPacienteCita);
router.post("/validar-paciente", patientsController.validarPaciente);

module.exports = router;
