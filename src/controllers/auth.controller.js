const usersRepository = require("../repositories/users.repository");
const auditLogsRepository = require("../repositories/audit-logs.repository");
const authService = require("../services/auth.service");

const authController = {
  async login(req, res) {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ error: "Email y contraseña son obligatorios." });
    }

    try {
      const usuario = await usersRepository.buscarParaLogin(email.toLowerCase().trim());
      if (!usuario) {
        return res.status(401).json({ error: "Credenciales inválidas." });
      }
      if (!usuario.activo) {
        return res.status(403).json({ error: "Esta cuenta ha sido deshabilitada." });
      }
      if (!(await authService.verificarPassword(password, usuario.password_hash))) {
        return res.status(401).json({ error: "Credenciales inválidas." });
      }

      const accessToken = authService.generarAccessToken(usuario);

      await auditLogsRepository.registrar({
        tipo: "LOGIN",
        idUsuario: usuario.id,
        mensaje: `Login exitoso: ${usuario.email} (rol: ${usuario.rol})`,
      });

      return res.status(200).json({
        success: true,
        accessToken,
        user: {
          id: usuario.id,
          nombre: usuario.nombre_completo,
          email: usuario.email,
          rol: usuario.rol,
        },
      });
    } catch (err) {
      console.error("[authController.login]", err.message);
      return res.status(500).json({ error: "Error interno del servidor." });
    }
  },

  async me(req, res) {
    return res.status(200).json({ user: req.usuario });
  },
};

module.exports = authController;
