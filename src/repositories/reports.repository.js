const pool = require("../config/database");

const reportsRepository = {
  async resumenGeneral(db = pool) {
    const r = await db.query(`
      SELECT
        COUNT(*) FILTER (WHERE eliminado = FALSE) AS total_citas,
        COUNT(*) FILTER (WHERE estado_cita = 'CONFIRMADA' AND eliminado = FALSE) AS atendidas,
        COUNT(*) FILTER (WHERE estado_cita = 'NO_ASISTIO' AND eliminado = FALSE) AS no_asistieron,
        COUNT(*) FILTER (WHERE estado_cita = 'CANCELADO') AS canceladas,
        COUNT(*) FILTER (WHERE estado_cita = 'CANCELADO' AND origen_cancelacion = 'CLINICA') AS canceladas_clinica,
        COUNT(*) FILTER (WHERE estado_cita = 'PENDIENTE_REASIGNACION' AND eliminado = FALSE) AS pendientes_reasignacion,
        COALESCE(SUM(tarifa_aplicada) FILTER (WHERE pago_confirmado = TRUE AND eliminado = FALSE), 0) AS ingresos_confirmados,
        COUNT(*) FILTER (WHERE pago_confirmado = TRUE AND eliminado = FALSE) AS pagos_confirmados,
        COUNT(*) FILTER (WHERE estado_cita IN ('PENDIENTE_COORDINACION','PENDIENTE_CARTA','PENDIENTE_APROBACION_CARTA','PENDIENTE_ELECCION_PAGO','PENDIENTE_PAGO','CITA_COORDINADA','PENDIENTE_REASIGNACION') AND eliminado = FALSE) AS en_proceso
      FROM Citas
    `);
    return r.rows[0];
  },

  async porEspecialidad(db = pool) {
    const r = await db.query(`
      SELECT COALESCE(e.nombre_especialidad, c.servicio_soat) AS nombre_especialidad, COUNT(*) AS total,
             COUNT(*) FILTER (WHERE c.estado_cita = 'CONFIRMADA') AS atendidas,
             COUNT(*) FILTER (WHERE c.estado_cita = 'NO_ASISTIO') AS no_asistieron
      FROM Citas c
      LEFT JOIN Especialidades e ON c.id_especialidad = e.id
      WHERE c.eliminado = FALSE
      GROUP BY COALESCE(e.nombre_especialidad, c.servicio_soat)
      ORDER BY total DESC
    `);
    return r.rows;
  },

  async porCanal(db = pool) {
    const r = await db.query(`
      SELECT
        COALESCE(canal_pago, 'sin_asignar') AS canal,
        COUNT(*) AS total,
        COUNT(*) FILTER (WHERE pago_confirmado = TRUE) AS confirmados
      FROM Citas
      WHERE eliminado = FALSE
      GROUP BY canal_pago
    `);
    return r.rows;
  },

  async porTipoPaciente(db = pool) {
    const r = await db.query(`
      SELECT tipo_paciente, COUNT(*) AS total
      FROM Citas
      WHERE eliminado = FALSE
      GROUP BY tipo_paciente
      ORDER BY total DESC
    `);
    return r.rows;
  },

  async porMes(db = pool) {
    const r = await db.query(`
      SELECT
        TO_CHAR(fecha_registro, 'YYYY-MM') AS mes,
        COUNT(*) AS total,
        COUNT(*) FILTER (WHERE estado_cita = 'CONFIRMADA') AS atendidas,
        COUNT(*) FILTER (WHERE estado_cita = 'NO_ASISTIO') AS no_asistieron,
        COALESCE(SUM(tarifa_aplicada) FILTER (WHERE pago_confirmado = TRUE), 0) AS ingresos
      FROM Citas
      WHERE eliminado = FALSE
      GROUP BY TO_CHAR(fecha_registro, 'YYYY-MM')
      ORDER BY mes DESC
      LIMIT 12
    `);
    return r.rows;
  },
};

module.exports = reportsRepository;
