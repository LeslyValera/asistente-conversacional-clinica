const pool = require("../config/database");
const authService = require("../services/authService");

const ROLES_VALIDOS = ["SECRETARIA", "ADMINISTRACION", "DUENO"];

const usuariosController = {
  async listar(req, res) {
    try {
      const result = await pool.query(
        `SELECT id, nombre_completo, email, rol, activo, fecha_creacion
         FROM Usuarios WHERE rol != 'DEVELOPER'
         ORDER BY fecha_creacion DESC`,
      );
      return res.status(200).json(result.rows);
    } catch (err) {
      console.error("[usuariosController.listar]", err.message);
      return res.status(500).json({ error: "Error al listar usuarios." });
    }
  },

  async crear(req, res) {
    const { nombre_completo, email, password, rol } = req.body;

    if (!nombre_completo?.trim() || !email?.trim() || !password || !rol) {
      return res
        .status(400)
        .json({ error: "Todos los campos son obligatorios." });
    }

    if (!ROLES_VALIDOS.includes(rol)) {
      return res.status(400).json({
        error: `Rol inválido. Opciones: ${ROLES_VALIDOS.join(", ")}`,
      });
    }

    if (password.length < 6) {
      return res
        .status(400)
        .json({ error: "La contraseña debe tener al menos 6 caracteres." });
    }

    try {
      const existe = await pool.query(
        "SELECT id FROM Usuarios WHERE email = $1",
        [email.toLowerCase().trim()],
      );
      if (existe.rows.length > 0) {
        return res
          .status(409)
          .json({ error: "Ya existe un usuario con ese email." });
      }

      const passwordHash = await authService.hashPassword(password);

      const result = await pool.query(
        `INSERT INTO Usuarios (nombre_completo, email, password_hash, rol)
         VALUES ($1, $2, $3, $4)
         RETURNING id, nombre_completo, email, rol, activo, fecha_creacion`,
        [nombre_completo.trim(), email.toLowerCase().trim(), passwordHash, rol],
      );

      await pool.query(
        `INSERT INTO Logs_Auditoria (tipo_evento, id_usuario, mensaje_log, estado_http)
         VALUES ('CREAR_USUARIO', $1, $2, 201)`,
        [
          req.usuario.id,
          `Usuario creado: ${email} (rol: ${rol}) por ${req.usuario.nombre}`,
        ],
      );

      return res.status(201).json(result.rows[0]);
    } catch (err) {
      console.error("[usuariosController.crear]", err.message);
      return res.status(500).json({ error: "Error al crear usuario." });
    }
  },

  async editar(req, res) {
    const { id } = req.params;
    const { nombre_completo, email, rol, activo } = req.body;

    if (!nombre_completo?.trim() || !email?.trim() || !rol) {
      return res
        .status(400)
        .json({ error: "Nombre, email y rol son obligatorios." });
    }

    if (!ROLES_VALIDOS.includes(rol)) {
      return res.status(400).json({
        error: `Rol inválido. Opciones: ${ROLES_VALIDOS.join(", ")}`,
      });
    }

    try {
      const target = await pool.query(
        "SELECT id, rol FROM Usuarios WHERE id = $1",
        [id],
      );
      if (target.rows.length === 0) {
        return res.status(404).json({ error: "Usuario no encontrado." });
      }
      if (target.rows[0].rol === "DEVELOPER") {
        return res
          .status(403)
          .json({ error: "No se puede editar cuentas DEVELOPER." });
      }

      const emailDup = await pool.query(
        "SELECT id FROM Usuarios WHERE email = $1 AND id != $2",
        [email.toLowerCase().trim(), id],
      );
      if (emailDup.rows.length > 0) {
        return res
          .status(409)
          .json({ error: "Ese email ya está en uso por otro usuario." });
      }

      const result = await pool.query(
        `UPDATE Usuarios
         SET nombre_completo = $1, email = $2, rol = $3, activo = $4
         WHERE id = $5
         RETURNING id, nombre_completo, email, rol, activo, fecha_creacion`,
        [
          nombre_completo.trim(),
          email.toLowerCase().trim(),
          rol,
          activo !== undefined ? activo : true,
          id,
        ],
      );

      await pool.query(
        `INSERT INTO Logs_Auditoria (tipo_evento, id_usuario, mensaje_log, estado_http)
         VALUES ('EDITAR_USUARIO', $1, $2, 200)`,
        [req.usuario.id, `Usuario #${id} editado por ${req.usuario.nombre}`],
      );

      return res.status(200).json(result.rows[0]);
    } catch (err) {
      console.error("[usuariosController.editar]", err.message);
      return res.status(500).json({ error: "Error al editar usuario." });
    }
  },

  async resetPassword(req, res) {
    const { id } = req.params;
    const { nueva_password } = req.body;

    if (!nueva_password || nueva_password.length < 6) {
      return res
        .status(400)
        .json({
          error: "La nueva contraseña debe tener al menos 6 caracteres.",
        });
    }

    try {
      const target = await pool.query(
        "SELECT id, rol, email FROM Usuarios WHERE id = $1",
        [id],
      );
      if (target.rows.length === 0) {
        return res.status(404).json({ error: "Usuario no encontrado." });
      }
      if (target.rows[0].rol === "DEVELOPER") {
        return res
          .status(403)
          .json({ error: "No se puede resetear cuentas DEVELOPER." });
      }

      const hash = await authService.hashPassword(nueva_password);
      await pool.query("UPDATE Usuarios SET password_hash = $1 WHERE id = $2", [
        hash,
        id,
      ]);

      await pool.query(
        `INSERT INTO Logs_Auditoria (tipo_evento, id_usuario, mensaje_log, estado_http)
         VALUES ('RESET_PASSWORD', $1, $2, 200)`,
        [
          req.usuario.id,
          `Contraseña reseteada para ${target.rows[0].email} por ${req.usuario.nombre}`,
        ],
      );

      return res
        .status(200)
        .json({ success: true, message: "Contraseña actualizada." });
    } catch (err) {
      console.error("[usuariosController.resetPassword]", err.message);
      return res.status(500).json({ error: "Error al resetear contraseña." });
    }
  },

  async cambiarPasswordPropia(req, res) {
    const { password_actual, nueva_password } = req.body;

    if (!password_actual || !nueva_password) {
      return res
        .status(400)
        .json({ error: "Contraseña actual y nueva son obligatorias." });
    }
    if (nueva_password.length < 6) {
      return res
        .status(400)
        .json({
          error: "La nueva contraseña debe tener al menos 6 caracteres.",
        });
    }

    try {
      const result = await pool.query(
        "SELECT password_hash FROM Usuarios WHERE id = $1",
        [req.usuario.id],
      );
      if (result.rows.length === 0) {
        return res.status(404).json({ error: "Usuario no encontrado." });
      }

      const valida = await authService.verificarPassword(
        password_actual,
        result.rows[0].password_hash,
      );
      if (!valida) {
        return res
          .status(401)
          .json({ error: "La contraseña actual es incorrecta." });
      }

      const hash = await authService.hashPassword(nueva_password);
      await pool.query("UPDATE Usuarios SET password_hash = $1 WHERE id = $2", [
        hash,
        req.usuario.id,
      ]);

      return res
        .status(200)
        .json({ success: true, message: "Contraseña cambiada exitosamente." });
    } catch (err) {
      console.error("[usuariosController.cambiarPasswordPropia]", err.message);
      return res.status(500).json({ error: "Error al cambiar contraseña." });
    }
  },

  async reemplazarPasswordDeveloper(req, res) {
    const { nueva_password } = req.body;

    if (req.usuario.rol !== "DEVELOPER") {
      return res
        .status(403)
        .json({ error: "Solo DEVELOPER puede usar este endpoint." });
    }
    if (!nueva_password || nueva_password.length < 6) {
      return res
        .status(400)
        .json({
          error: "La nueva contraseña debe tener al menos 6 caracteres.",
        });
    }

    try {
      const hash = await authService.hashPassword(nueva_password);
      await pool.query("UPDATE Usuarios SET password_hash = $1 WHERE id = $2", [
        hash,
        req.usuario.id,
      ]);

      await pool.query(
        `INSERT INTO Logs_Auditoria (tipo_evento, id_usuario, mensaje_log, estado_http)
         VALUES ('REEMPLAZAR_PASSWORD_DEVELOPER', $1, $2, 200)`,
        [req.usuario.id, `Developer reemplazó su propia contraseña`],
      );

      return res
        .status(200)
        .json({
          success: true,
          message: "Contraseña reemplazada exitosamente.",
        });
    } catch (err) {
      console.error("[reemplazarPasswordDeveloper]", err.message);
      return res.status(500).json({ error: "Error al reemplazar contraseña." });
    }
  },

  async eliminar(req, res) {
    const { id } = req.params;

    try {
      const target = await pool.query(
        "SELECT id, rol, email FROM Usuarios WHERE id = $1",
        [id],
      );
      if (target.rows.length === 0) {
        return res.status(404).json({ error: "Usuario no encontrado." });
      }
      if (target.rows[0].rol === "DEVELOPER") {
        return res
          .status(403)
          .json({ error: "No se puede eliminar cuentas DEVELOPER." });
      }
      if (parseInt(id) === req.usuario.id) {
        return res
          .status(400)
          .json({ error: "No puedes eliminarte a ti mismo." });
      }

      await pool.query("DELETE FROM Usuarios WHERE id = $1", [id]);

      await pool.query(
        `INSERT INTO Logs_Auditoria (tipo_evento, id_usuario, mensaje_log, estado_http)
         VALUES ('ELIMINAR_USUARIO', $1, $2, 200)`,
        [
          req.usuario.id,
          `Usuario ${target.rows[0].email} eliminado por ${req.usuario.nombre}`,
        ],
      );

      return res
        .status(200)
        .json({ success: true, message: "Usuario eliminado." });
    } catch (err) {
      console.error("[usuariosController.eliminar]", err.message);
      return res.status(500).json({ error: "Error al eliminar usuario." });
    }
  },
};

module.exports = usuariosController;
