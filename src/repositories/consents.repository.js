const pool = require("../config/database");

const consentsRepository = {
  async ultimaDecision(telefono, db = pool) {
    const r = await db.query(
      `SELECT version, decision, fecha
       FROM Consentimientos
       WHERE telefono = $1
       ORDER BY fecha DESC, id DESC
       LIMIT 1`,
      [telefono],
    );
    return r.rows[0] || null;
  },

  async registrar({ telefono, version, decision, messageSid = null, payload = null }, db = pool) {
    await db.query(
      `INSERT INTO Consentimientos (telefono, version, decision, message_sid, button_payload)
       VALUES ($1, $2, $3, $4, $5)`,
      [telefono, version, decision, messageSid, payload],
    );
  },

  async contarAceptacionesActivas(db = pool) {
    const r = await db.query(
      `SELECT COUNT(*)::int AS total FROM (
         SELECT DISTINCT ON (telefono) decision
         FROM Consentimientos
         ORDER BY telefono, fecha DESC, id DESC
       ) u WHERE decision = 'ACEPTO'`,
    );
    return r.rows[0].total;
  },
};

module.exports = consentsRepository;
