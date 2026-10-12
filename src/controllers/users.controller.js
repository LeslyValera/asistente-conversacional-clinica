const usersRepository = require("../repositories/users.repository");
const auditLogsRepository = require("../repositories/audit-logs.repository");
const authService = require("../services/auth.service");

const ROLES_VALIDOS = ["SECRETARIA", "ADMINISTRACION", "DUENO"];

function registrarEvento(tipo, req, mensaje, estadoHttp = 200) {
  return auditLogsRepository.registrar({ tipo, idUsuario: req.usuario.id, mensaje, estadoHttp });
}

const usuariosController = {
  async listar(req, res) {
    try {
      return res.status(200).json(await usersRepository.listarGestionables());
    } catch (err) {
      console.error("[usuariosController.listar]", err.message);
      return res.status(500).json({ error: "Error al listar usuarios." });
    }
  },

  async crear(req, res) {
    const { nombre_completo, email, password, rol } = req.body;

    if (!nombre_completo?.trim() || !email?.trim() || !password || !rol) {
      return res.status(400).json({ error: "Todos los campos son obligatorios." });
    }
    if (!ROLES_VALIDOS.includes(rol)) {
      return res.status(400).json({ error: `Rol inválido. Opciones: ${ROLES_VALIDOS.join(", ")}` });
    }
    const errorPassword = authService.validarPassword(password);
    if (errorPassword) return res.status(400).json({ error: errorPassword });

    const emailNormalizado = email.toLowerCase().trim();
    try {
      if (await usersRepository.existeEmail(emailNormalizado)) {
        return res.status(409).json({ error: "Ya existe un usuario con ese email." });
      }

      const usuario = await usersRepository.crear({
        nombreCompleto: nombre_completo.trim(),
        email: emailNormalizado,
        passwordHash: await authService.hashPassword(password),
        rol,
      });

      await registrarEvento("CREAR_USUARIO", req, `Usuario creado: ${email} (rol: ${rol}) por ${req.usuario.nombre}`, 201);

      return res.status(201).json(usuario);
    } catch (err) {
      console.error("[usuariosController.crear]", err.message);
      return res.status(500).json({ error: "Error al crear usuario." });
    }
  },

  async editar(req, res) {
    const { id } = req.params;
    const { nombre_completo, email, rol, activo } = req.body;

    if (!nombre_completo?.trim() || !email?.trim() || !rol) {
      return res.status(400).json({ error: "Nombre, email y rol son obligatorios." });
    }
    if (!ROLES_VALIDOS.includes(rol)) {
      return res.status(400).json({ error: `Rol inválido. Opciones: ${ROLES_VALIDOS.join(", ")}` });
    }

    const emailNormalizado = email.toLowerCase().trim();
    try {
      const objetivo = await usersRepository.obtenerRol(id);
      if (!objetivo) {
        return res.status(404).json({ error: "Usuario no encontrado." });
      }
      if (objetivo.rol === "DEVELOPER") {
        return res.status(403).json({ error: "No se puede editar cuentas DEVELOPER." });
      }
      if (await usersRepository.existeEmailEnOtro(emailNormalizado, id)) {
        return res.status(409).json({ error: "Ese email ya está en uso por otro usuario." });
      }

      const usuario = await usersRepository.actualizar(id, {
        nombreCompleto: nombre_completo.trim(),
        email: emailNormalizado,
        rol,
        activo: activo !== undefined ? activo : true,
      });

      await registrarEvento("EDITAR_USUARIO", req, `Usuario #${id} editado por ${req.usuario.nombre}`);

      return res.status(200).json(usuario);
    } catch (err) {
      console.error("[usuariosController.editar]", err.message);
      return res.status(500).json({ error: "Error al editar usuario." });
    }
  },

  async resetPassword(req, res) {
    const { id } = req.params;
    const { nueva_password } = req.body;

    const errorPassword = authService.validarPassword(nueva_password);
    if (errorPassword) return res.status(400).json({ error: errorPassword });

    try {
      const objetivo = await usersRepository.obtenerRolYEmail(id);
      if (!objetivo) {
        return res.status(404).json({ error: "Usuario no encontrado." });
      }
      if (objetivo.rol === "DEVELOPER") {
        return res.status(403).json({ error: "No se puede resetear cuentas DEVELOPER." });
      }

      await usersRepository.actualizarPassword(id, await authService.hashPassword(nueva_password));
      await registrarEvento("RESET_PASSWORD", req, `Contraseña reseteada para ${objetivo.email} por ${req.usuario.nombre}`);

      return res.status(200).json({ success: true, message: "Contraseña actualizada." });
    } catch (err) {
      console.error("[usuariosController.resetPassword]", err.message);
      return res.status(500).json({ error: "Error al resetear contraseña." });
    }
  },

  async cambiarPasswordPropia(req, res) {
    const { password_actual, nueva_password } = req.body;

    if (!password_actual || !nueva_password) {
      return res.status(400).json({ error: "Contraseña actual y nueva son obligatorias." });
    }
    const errorPassword = authService.validarPassword(nueva_password);
    if (errorPassword) return res.status(400).json({ error: errorPassword });

    try {
      const actual = await usersRepository.obtenerPassword(req.usuario.id);
      if (!actual) {
        return res.status(404).json({ error: "Usuario no encontrado." });
      }
      if (!(await authService.verificarPassword(password_actual, actual.password_hash))) {
        return res.status(400).json({ error: "La contraseña actual es incorrecta." });
      }

      await usersRepository.actualizarPassword(req.usuario.id, await authService.hashPassword(nueva_password));

      return res.status(200).json({ success: true, message: "Contraseña cambiada exitosamente." });
    } catch (err) {
      console.error("[usuariosController.cambiarPasswordPropia]", err.message);
      return res.status(500).json({ error: "Error al cambiar contraseña." });
    }
  },

  async reemplazarPasswordDeveloper(req, res) {
    const { nueva_password } = req.body;

    if (req.usuario.rol !== "DEVELOPER") {
      return res.status(403).json({ error: "Solo DEVELOPER puede usar este endpoint." });
    }
    const errorPassword = authService.validarPassword(nueva_password);
    if (errorPassword) return res.status(400).json({ error: errorPassword });

    try {
      await usersRepository.actualizarPassword(req.usuario.id, await authService.hashPassword(nueva_password));
      await registrarEvento("REEMPLAZAR_PASSWORD_DEVELOPER", req, `Developer reemplazó su propia contraseña`);

      return res.status(200).json({ success: true, message: "Contraseña reemplazada exitosamente." });
    } catch (err) {
      console.error("[reemplazarPasswordDeveloper]", err.message);
      return res.status(500).json({ error: "Error al reemplazar contraseña." });
    }
  },

  async eliminar(req, res) {
    const { id } = req.params;

    try {
      const objetivo = await usersRepository.obtenerRolYEmail(id);
      if (!objetivo) {
        return res.status(404).json({ error: "Usuario no encontrado." });
      }
      if (objetivo.rol === "DEVELOPER") {
        return res.status(403).json({ error: "No se puede eliminar cuentas DEVELOPER." });
      }
      if (Number(id) === req.usuario.id) {
        return res.status(400).json({ error: "No puedes eliminarte a ti mismo." });
      }

      let desactivado = false;
      try {
        await usersRepository.eliminar(id);
      } catch (errBorrado) {
        if (errBorrado.code !== "23503") throw errBorrado;
        await usersRepository.desactivar(id);
        desactivado = true;
      }

      await registrarEvento(
        desactivado ? "DESACTIVAR_USUARIO" : "ELIMINAR_USUARIO",
        req,
        desactivado
          ? `Usuario ${objetivo.email} desactivado por ${req.usuario.nombre} (tiene historial asociado)`
          : `Usuario ${objetivo.email} eliminado por ${req.usuario.nombre}`,
      );

      return res.status(200).json({
        success: true,
        desactivado,
        message: desactivado
          ? "El usuario tiene historial registrado; se desactivó en lugar de eliminarse."
          : "Usuario eliminado.",
      });
    } catch (err) {
      console.error("[usuariosController.eliminar]", err.message);
      return res.status(500).json({ error: "Error al eliminar usuario." });
    }
  },
};

module.exports = usuariosController;
