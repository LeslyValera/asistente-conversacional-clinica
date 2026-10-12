const express = require("express");
const router = express.Router();

const usersController = require("../controllers/users.controller");
const { requireAuth, requireRole } = require("../middleware/auth.middleware");

const gestion = [requireAuth, requireRole("DUENO", "DEVELOPER")];

router.get("/usuarios", ...gestion, usersController.listar);
router.post("/usuarios", ...gestion, usersController.crear);
router.put("/usuarios/:id", ...gestion, usersController.editar);
router.delete("/usuarios/:id", ...gestion, usersController.eliminar);
router.patch("/usuarios/:id/reset-password", ...gestion, usersController.resetPassword);

router.patch("/perfil/cambiar-password", requireAuth, usersController.cambiarPasswordPropia);
router.patch(
  "/perfil/reemplazar-password-developer",
  requireAuth,
  requireRole("DEVELOPER"),
  usersController.reemplazarPasswordDeveloper,
);

module.exports = router;
