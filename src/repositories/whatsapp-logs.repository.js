const pool = require("../config/database");

const whatsappLogsRepository = {
  registrarEntrada({ telefono, mensaje, paso, idSesion }, db = pool) {
    return db.query(
      `INSERT INTO Logs_WhatsApp (telefono, direccion, mensaje, paso_sesion, id_sesion)
       VALUES ($1, 'IN', $2, $3, $4)`,
      [telefono, mensaje, paso, idSesion],
    );
  },

  registrarSalida({ telefono, mensaje, idSesion }, db = pool) {
    return db.query(
      `INSERT INTO Logs_WhatsApp (telefono, direccion, mensaje, id_sesion)
       VALUES ($1, 'OUT', $2, $3)`,
      [telefono, mensaje, idSesion],
    );
  },

  registrarTiempoRespuesta({ telefono, milisegundos }, db = pool) {
    return db.query(
      `UPDATE Logs_WhatsApp SET tiempo_respuesta_ms = $1
       WHERE id = (SELECT id FROM Logs_WhatsApp WHERE telefono = $2 AND direccion = 'IN' ORDER BY fecha DESC LIMIT 1)`,
      [milisegundos, telefono],
    );
  },

  async vincularCita({ idCita, idSesion }, db = pool) {
    await db.query(`UPDATE Logs_WhatsApp SET id_cita = $1 WHERE id_sesion = $2`, [idCita, idSesion]);
  },

  async anonimizarTelefono({ telefono, alias }, db = pool) {
    const r = await db.query(`UPDATE Logs_WhatsApp SET telefono = $1, mensaje = NULL WHERE telefono = $2`, [alias, telefono]);
    return r.rowCount;
  },

  async ocultarTextoEnSesion({ idSesion, texto, textoOriginal, reemplazo }, db = pool) {
    const r = await db.query(
      `UPDATE Logs_WhatsApp
       SET mensaje = CASE WHEN mensaje = $3 THEN $4 ELSE REPLACE(mensaje, $2, $4) END
       WHERE id_sesion = $1 AND (mensaje = $3 OR mensaje LIKE '%' || $2 || '%')`,
      [idSesion, texto, textoOriginal, reemplazo],
    );
    return r.rowCount;
  },
};

module.exports = whatsappLogsRepository;
