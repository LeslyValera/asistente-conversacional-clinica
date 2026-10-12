const pool = require("../config/database");

const patientNoticesRepository = {
  async existe(telefono, dni, db = pool) {
    const r = await db.query("SELECT 1 FROM Avisos_Paciente WHERE telefono = $1 AND dni = $2 LIMIT 1", [telefono, dni]);
    return r.rows.length > 0;
  },

  async registrarContinuar({ telefono, dni, version, payload, messageSid, idSesion }, db = pool) {
    await db.query(
      `INSERT INTO Avisos_Paciente (telefono, dni, version, boton, button_payload, message_sid, id_sesion)
       VALUES ($1, $2, $3, 'CONTINUAR', $4, $5, $6)`,
      [telefono, dni, version, payload, messageSid, idSesion],
    );
  },
};

module.exports = patientNoticesRepository;
