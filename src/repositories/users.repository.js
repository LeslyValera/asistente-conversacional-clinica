const pool = require("../config/database");

const usersRepository = {
  async listarGestionables(db = pool) {
    const r = await db.query(
      `SELECT id, nombre_completo, email, rol, activo, fecha_creacion
       FROM Usuarios WHERE rol != 'DEVELOPER'
       ORDER BY fecha_creacion DESC`,
    );
    return r.rows;
  },

  async existeEmail(email, db = pool) {
    const r = await db.query("SELECT id FROM Usuarios WHERE email = $1", [email]);
    return r.rows.length > 0;
  },

  async existeEmailEnOtro(email, id, db = pool) {
    const r = await db.query("SELECT id FROM Usuarios WHERE email = $1 AND id != $2", [email, id]);
    return r.rows.length > 0;
  },

  async crear({ nombreCompleto, email, passwordHash, rol }, db = pool) {
    const r = await db.query(
      `INSERT INTO Usuarios (nombre_completo, email, password_hash, rol)
       VALUES ($1, $2, $3, $4)
       RETURNING id, nombre_completo, email, rol, activo, fecha_creacion`,
      [nombreCompleto, email, passwordHash, rol],
    );
    return r.rows[0];
  },

  async obtenerRol(id, db = pool) {
    const r = await db.query("SELECT id, rol FROM Usuarios WHERE id = $1", [id]);
    return r.rows[0] || null;
  },

  async obtenerRolYEmail(id, db = pool) {
    const r = await db.query("SELECT id, rol, email FROM Usuarios WHERE id = $1", [id]);
    return r.rows[0] || null;
  },

  async actualizar(id, { nombreCompleto, email, rol, activo }, db = pool) {
    const r = await db.query(
      `UPDATE Usuarios
       SET nombre_completo = $1, email = $2, rol = $3, activo = $4
       WHERE id = $5
       RETURNING id, nombre_completo, email, rol, activo, fecha_creacion`,
      [nombreCompleto, email, rol, activo, id],
    );
    return r.rows[0];
  },

  async obtenerPassword(id, db = pool) {
    const r = await db.query("SELECT password_hash FROM Usuarios WHERE id = $1", [id]);
    return r.rows[0] || null;
  },

  async actualizarPassword(id, passwordHash, db = pool) {
    await db.query("UPDATE Usuarios SET password_hash = $1 WHERE id = $2", [passwordHash, id]);
  },

  async eliminar(id, db = pool) {
    await db.query("DELETE FROM Usuarios WHERE id = $1", [id]);
  },

  async desactivar(id, db = pool) {
    await db.query("UPDATE Usuarios SET activo = FALSE WHERE id = $1", [id]);
  },

  async buscarParaLogin(email, db = pool) {
    const r = await db.query(
      "SELECT id, nombre_completo, email, password_hash, rol, activo FROM Usuarios WHERE email = $1",
      [email],
    );
    return r.rows[0] || null;
  },

  async buscarSesion(id, db = pool) {
    const r = await db.query("SELECT id, email, rol, nombre_completo, activo FROM Usuarios WHERE id = $1", [id]);
    return r.rows[0] || null;
  },
};

module.exports = usersRepository;
