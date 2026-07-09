const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");

const SALT_ROUNDS = 12;
const ACCESS_TOKEN_EXPIRY = "8h";

const authService = {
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