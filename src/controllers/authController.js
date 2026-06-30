const pool = require("../config/database");
const authService = require("../services/authService");

const authController = {
  async login(req, res) {
    const { email, password } = req.body;

    if (!email || !password) {
      return res
        .status(400)
        .json({ error: "Email y contraseña son obligatorios." });
    }

    const emailNormalizado = email.toLowerCase().trim();

    try {
      const result = await pool.query(
        "SELECT id, nombre_completo, email, password_hash, rol, activo FROM Usuarios WHERE email = $1",
        [emailNormalizado],
      );

      if (result.rows.length === 0) {
        return res.status(401).json({ error: "Credenciales inválidas." });
      }

      const usuario = result.rows[0];

      if (!usuario.activo) {
        return res
          .status(403)
          .json({ error: "Esta cuenta ha sido deshabilitada." });
      }

      const passwordValida = await authService.verificarPassword(
        password,
        usuario.password_hash,
      );

      if (!passwordValida) {
        return res.status(401).json({ error: "Credenciales inválidas." });
      }

      const accessToken = authService.generarAccessToken(usuario);

      await pool.query(
        `INSERT INTO Logs_Auditoria (tipo_evento, id_usuario, mensaje_log, estado_http)
         VALUES ('LOGIN', $1, $2, 200)`,
        [usuario.id, `Login exitoso: ${usuario.email} (rol: ${usuario.rol})`],
      );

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
