const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");

const SALT_ROUNDS = 12;
const ACCESS_TOKEN_EXPIRY = "8h";
const POLITICA_PASSWORD = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/;
const MENSAJE_POLITICA_PASSWORD =
  "La contraseña debe tener al menos 8 caracteres e incluir una mayúscula, una minúscula y un número.";

const authService = {
  validarPassword(password) {
    if (typeof password !== "string" || !POLITICA_PASSWORD.test(password)) {
      return MENSAJE_POLITICA_PASSWORD;
    }
    return null;
  },

  async hashPassword(plainPassword) {
    return bcrypt.hash(plainPassword, SALT_ROUNDS);
  },

  async verificarPassword(plainPassword, hash) {
    return bcrypt.compare(plainPassword, hash);
  },

  generarAccessToken(usuario) {
    return jwt.sign(
      {
        sub: usuario.id,
        email: usuario.email,
        rol: usuario.rol,
        nombre: usuario.nombre_completo,
      },
      process.env.JWT_SECRET,
      { expiresIn: ACCESS_TOKEN_EXPIRY, algorithm: "HS256" }
    );
  },

};

module.exports = authService;