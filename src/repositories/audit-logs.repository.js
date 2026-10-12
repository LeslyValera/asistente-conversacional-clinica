const pool = require("../config/database");

const auditLogsRepository = {
  async registrar(
    { tipo, idUsuario = null, dni = null, idCita = null, mensaje, estadoAnterior = null, estadoNuevo = null, estadoHttp = 200 },
    db = pool,
  ) {
    await db.query(
      `INSERT INTO Logs_Auditoria
         (tipo_evento, id_usuario, dni_implicado, id_cita, mensaje_log, estado_anterior, estado_nuevo, estado_http)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [tipo, idUsuario, dni, idCita, mensaje, estadoAnterior, estadoNuevo, estadoHttp],
    );
  },

  async existePagoDigitalProcesado(paymentId, db = pool) {
    const r = await db.query(
      `SELECT id FROM Logs_Auditoria
       WHERE tipo_evento = 'PAGO_DIGITAL_CONFIRMADO'
         AND mensaje_log LIKE $1
       LIMIT 1`,
      [`%PaymentID: ${paymentId}%`],
    );
    return r.rows.length > 0;
  },

  async listar({ tipo, max }, db = pool) {
    let q = `
      SELECT l.id, l.tipo_evento, l.dni_implicado, l.id_cita, l.mensaje_log,
             l.estado_http, l.estado_anterior, l.estado_nuevo, l.fecha_evento,
             u.nombre_completo AS usuario_nombre
      FROM Logs_Auditoria l
      LEFT JOIN Usuarios u ON l.id_usuario = u.id
    `;
    const params = [];
    if (tipo) {
      q += " WHERE l.tipo_evento = $1";
      params.push(tipo);
    }
    q += ` ORDER BY l.id DESC LIMIT ${max}`;
    const r = await db.query(q, params);
    return r.rows;
  },
};

module.exports = auditLogsRepository;
