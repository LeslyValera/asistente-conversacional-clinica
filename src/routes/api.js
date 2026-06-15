const express = require("express");
const router = express.Router();

const pacientesController = require("../controllers/pacientesController");
const citasController = require("../controllers/citasController");

const whatsappController = require('../controllers/whatsappController');

const pagosController = require('../controllers/pagosController');

router.post("/validar-paciente", pacientesController.validarPaciente);
router.get("/validar-seguro/:dni", pacientesController.validarSeguro);

router.post("/registrar-paciente-cita", citasController.registrarPacienteCita);
router.get("/citas", citasController.obtenerCitas);
router.patch("/citas/:id", citasController.actualizarCita);

router.get("/medicos", citasController.obtenerMedicos);
router.get("/logs-auditoria", citasController.obtenerLogs);

router.post('/whatsapp', whatsappController.recibirMensaje);

router.post('/webhook-pago', pagosController.recibirWebhook);

module.exports = router;