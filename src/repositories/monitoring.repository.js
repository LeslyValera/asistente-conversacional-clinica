const pool = require("../config/database");

const ESTADOS_SESION = ["SENDING", "DELIVERED", "READ"];

function filtrosDeSesiones({ desde, hasta, estado }) {
  const filtros = [];
  const params = [];
  if (desde) {
    params.push(desde);
    filtros.push(`session_start >= $${params.length}::date`);
  }
  if (hasta) {
    params.push(hasta);
    filtros.push(`session_start < $${params.length}::date + 1`);
  }
  if (estado && ESTADOS_SESION.includes(estado)) {
    params.push(estado);
    filtros.push(`estado = $${params.length}`);
  }
  return { where: filtros.length ? `WHERE ${filtros.join(" AND ")}` : "", params };
}

const monitoringRepository = {
  async resumenWhatsapp(db = pool) {
    const r = await db.query(`SELECT
      COUNT(*) FILTER (WHERE direccion = 'IN') AS total_in,
      COUNT(*) FILTER (WHERE direccion = 'OUT') AS total_out,
      ROUND(AVG(tiempo_respuesta_ms) FILTER (WHERE tiempo_respuesta_ms IS NOT NULL)) AS avg_response_ms,
      MAX(tiempo_respuesta_ms) AS max_response_ms,
      COUNT(DISTINCT telefono) AS numeros_unicos,
      COUNT(*) FILTER (WHERE fecha > NOW() - INTERVAL '24 hours') AS mensajes_24h
     FROM Logs_WhatsApp`);
    return r.rows[0];
  },

  async whatsappPorNumero(db = pool) {
    const r = await db.query(`SELECT telefono,
      COUNT(*) FILTER (WHERE direccion = 'IN') AS msgs_in,
      COUNT(*) FILTER (WHERE direccion = 'OUT') AS msgs_out,
      ROUND(AVG(tiempo_respuesta_ms) FILTER (WHERE tiempo_respuesta_ms IS NOT NULL)) AS avg_ms,
      MIN(fecha) AS primera_interaccion,
      MAX(fecha) AS ultima_interaccion
     FROM Logs_WhatsApp GROUP BY telefono ORDER BY ultima_interaccion DESC LIMIT 50`);
    return r.rows;
  },

  async mensajesRecientes(db = pool) {
    const r = await db.query(`SELECT * FROM Logs_WhatsApp ORDER BY fecha DESC LIMIT 100`);
    return r.rows;
  },

  async mensajesPorHora(db = pool) {
    const r = await db.query(`SELECT
      EXTRACT(HOUR FROM (fecha AT TIME ZONE current_setting('TimeZone')) AT TIME ZONE 'America/Lima') AS hora,
      COUNT(*) AS total
     FROM Logs_WhatsApp WHERE direccion = 'IN'
     GROUP BY hora ORDER BY hora`);
    return r.rows;
  },

  async resumenSesiones(filtros, db = pool) {
    const { where, params } = filtrosDeSesiones(filtros);
    const r = await db.query(
      `SELECT
         COUNT(*)::int                                        AS total_sesiones,
         COUNT(*) FILTER (WHERE estado = 'SENDING')::int      AS n_sending,
         COUNT(*) FILTER (WHERE estado = 'DELIVERED')::int    AS n_delivered,
         COUNT(*) FILTER (WHERE estado = 'READ')::int         AS n_read,
         ROUND(100.0 * COUNT(*) FILTER (WHERE estado = 'SENDING')
               / NULLIF(COUNT(*), 0), 2)                      AS error_rate,
         ROUND(AVG(response_time_min), 6)                     AS response_time_min_prom,
         ROUND(MAX(response_time_min), 6)                     AS response_time_min_max
       FROM v_logs_sesiones ${where}`,
      params,
    );
    return r.rows[0];
  },

  async listarSesiones(filtros, { limit, offset }, db = pool) {
    const { where, params } = filtrosDeSesiones(filtros);
    const r = await db.query(
      `SELECT id_log, telefono, session_start, primera_respuesta, session_end,
              estado, response_time_min, id_cita, total_mensajes,
              mensajes_in, mensajes_out, paso_final
       FROM v_logs_sesiones ${where}
       ORDER BY session_start DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, offset],
    );
    return r.rows;
  },

  async pasosDeAbandono(filtros, db = pool) {
    const { where, params } = filtrosDeSesiones(filtros);
    const r = await db.query(
      `SELECT COALESCE(paso_final, 'sin_paso') AS paso_final, COUNT(*)::int AS total
       FROM v_logs_sesiones
       ${where ? where + " AND" : "WHERE"} estado <> 'DELIVERED'
       GROUP BY 1 ORDER BY total DESC`,
      params,
    );
    return r.rows;
  },
};

module.exports = monitoringRepository;
