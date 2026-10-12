const express = require("express");
const router = express.Router();

const privacyController = require("../controllers/privacy.controller");
const { requireAuth, requireRole } = require("../middleware/auth.middleware");

const soloDueno = [requireAuth, requireRole("DUENO")];

router.get("/privacidad/gestion", ...soloDueno, privacyController.obtenerGestion);
router.put("/privacidad/gestion/borrador", ...soloDueno, privacyController.guardarBorrador);
router.post("/privacidad/gestion/publicar", ...soloDueno, privacyController.publicar);
router.get("/privacidad/gestion/versiones/:version", ...soloDueno, privacyController.obtenerVersion);

module.exports = router;
