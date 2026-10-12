const jwt = require("jsonwebtoken");
const usersRepository = require("../repositories/users.repository");

async function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Token de autenticación faltante." });
  }

  const token = authHeader.split(" ")[1];

  let payload;
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET, {
      algorithms: ["HS256"],
    });
  } catch (err) {
    if (err.name === "TokenExpiredError") {
      return res
        .status(401)
        .json({ error: "Token expirado.", code: "TOKEN_EXPIRED" });
    }
    return res.status(401).json({ error: "Token inválido." });
  }

  try {
    const usuario = await usersRepository.buscarSesion(payload.sub);
    if (!usuario || !usuario.activo) {
      return res.status(401).json({ error: "La cuenta ya no está activa.", code: "USUARIO_INACTIVO" });
    }
    req.usuario = {
      id: usuario.id,
      email: usuario.email,
      rol: usuario.rol,
      nombre: usuario.nombre_completo,
    };
  } catch (err) {
    console.error("[requireAuth]", err.message);
    return res.status(503).json({ error: "No se pudo validar la sesión. Intenta nuevamente." });
  }

  next();
}

function requireRole(...rolesPermitidos) {
  return (req, res, next) => {
    if (!req.usuario) {
      return res.status(401).json({ error: "No autenticado." });
    }
    if (!rolesPermitidos.includes(req.usuario.rol)) {
      return res.status(403).json({
        error: `Acceso denegado. Se requiere uno de estos roles: ${rolesPermitidos.join(", ")}.`,
      });
    }
    next();
  };
}

module.exports = { requireAuth, requireRole };
