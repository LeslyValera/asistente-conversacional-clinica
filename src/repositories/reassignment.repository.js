const pool = require("../config/database");

const ESTADOS_CON_MEDICO = [
  "PENDIENTE_ELECCION_PAGO",
  "PENDIENTE_PAGO",
  "PAGO_EXPIRADO",
  "PENDIENTE_APROBACION_CARTA",
  "CITA_COORDINADA",
];

const SQL_CITA_FUTURA = `(c.fecha_cita + COALESCE(c.hora_inicio_cita, TIME '23:59')) > (NOW() AT TIME ZONE 'America/Lima')`;

const SQL_CITAS_AFECTADAS_WHERE = `
  c.eliminado = FALSE
  AND c.id_medico IS NOT NULL
  AND c.fecha_cita IS NOT NULL
  AND c.estado_cita = ANY($1::text[])
  AND ${SQL_CITA_FUTURA}`;

const SQL_SELECT_CITA = `
  SELECT c.id, c.dni_paciente, c.estado_cita, c.tipo_paciente,
         c.id_especialidad, c.id_medico,
         TO_CHAR(c.fecha_cita, 'YYYY-MM-DD') AS fecha_cita,
         c.hora_inicio_cita, c.canal_pago, c.pago_confirmado,
         c.estado_previo_reasignacion, c.fecha_envio_reasignacion,
         (c.fecha_envio_reasignacion < NOW() - INTERVAL '2 days') AS mas_de_2_dias,
         p.nombres, p.apellidos, p.es_menor_edad, p.dni_apoderado,
         COALESCE(e.nombre_especialidad, c.servicio_soat) AS nombre_especialidad,
         m.nombres AS medico_nombres, m.apellidos AS medico_apellidos,
         m.activo AS medico_activo
  FROM Citas c
  JOIN Pacientes p ON c.dni_paciente = p.dni
  LEFT JOIN Especialidades e ON c.id_especialidad = e.id
  LEFT JOIN Medicos m ON c.id_medico = m.id`;

const reassignmentRepository = {
  ESTADOS_CON_MEDICO,
  SQL_CITAS_AFECTADAS_WHERE,

  async contarCitasFuturasDeMedico(idMedico, db = pool) {
    const r = await db.query(
      `SELECT COUNT(*)::int AS total FROM Citas c
       WHERE c.id_medico = $2 AND ${SQL_CITAS_AFECTADAS_WHERE}`,
      [ESTADOS_CON_MEDICO, idMedico],
    );
    return r.rows[0].total;
  },

  async listarAfectadas({ idMedico = null }, db = pool) {
    const params = [ESTADOS_CON_MEDICO];
    let filtro = "AND m.activo = FALSE";
    if (idMedico !== null) {
      params.push(idMedico);
      filtro = "AND c.id_medico = $2";
    }
    const r = await db.query(
      `${SQL_SELECT_CITA}
       WHERE ${SQL_CITAS_AFECTADAS_WHERE} ${filtro}
       ORDER BY c.fecha_cita ASC, c.hora_inicio_cita ASC`,
      params,
    );
    return r.rows;
  },

  async buscarAfectadaParaEnviar(id, db = pool) {
    const r = await db.query(
      `${SQL_SELECT_CITA}
       WHERE c.id = $2 AND ${SQL_CITAS_AFECTADAS_WHERE}
       FOR UPDATE OF c`,
      [ESTADOS_CON_MEDICO, id],
    );
    return r.rows[0] || null;
  },

  async bloquearAfectadasDeMedico(idMedico, db = pool) {
    const r = await db.query(
      `${SQL_SELECT_CITA}
       WHERE c.id_medico = $2 AND ${SQL_CITAS_AFECTADAS_WHERE}
       ORDER BY c.fecha_cita ASC, c.hora_inicio_cita ASC
       FOR UPDATE OF c`,
      [ESTADOS_CON_MEDICO, idMedico],
    );
    return r.rows;
  },

  async marcarParaReasignacion(id, db = pool) {
    await db.query(
      `UPDATE Citas
       SET estado_previo_reasignacion = estado_cita,
           estado_cita = 'PENDIENTE_REASIGNACION',
           fecha_envio_reasignacion = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [id],
    );
  },

  async listarPendientes(db = pool) {
    const r = await db.query(
      `${SQL_SELECT_CITA}
       WHERE c.eliminado = FALSE AND c.estado_cita = 'PENDIENTE_REASIGNACION'
       ORDER BY c.fecha_envio_reasignacion ASC NULLS FIRST`,
    );
    return r.rows;
  },

  async bloquearPendiente(id, db = pool) {
    const r = await db.query(
      `${SQL_SELECT_CITA}
       WHERE c.id = $1 AND c.eliminado = FALSE AND c.estado_cita = 'PENDIENTE_REASIGNACION'
       FOR UPDATE OF c`,
      [id],
    );
    return r.rows[0] || null;
  },

  async asignarNuevoMedico({ id, idMedico, fechaCita, horaInicio, horaFin, estado, coordinadoPor, reiniciarPlazoPago }, db = pool) {
    await db.query(
      `UPDATE Citas
       SET id_medico = $1,
           fecha_cita = $2,
           hora_inicio_cita = $3,
           hora_fin_cita = $4,
           estado_cita = $5,
           estado_previo_reasignacion = NULL,
           fecha_envio_reasignacion = NULL,
           coordinado_por = $6,
           fecha_limite_pago = CASE WHEN $7::boolean
                                    THEN CURRENT_TIMESTAMP + INTERVAL '24 hours'
                                    ELSE fecha_limite_pago END
       WHERE id = $8`,
      [idMedico, fechaCita, horaInicio, horaFin, estado, coordinadoPor, reiniciarPlazoPago, id],
    );
  },

  async bloquearCancelablePorClinica(id, db = pool) {
    const r = await db.query(
      `SELECT c.id FROM Citas c
       WHERE c.id = $2 AND (
         (${SQL_CITAS_AFECTADAS_WHERE})
         OR (c.eliminado = FALSE AND c.estado_cita = 'PENDIENTE_REASIGNACION')
       )
       FOR UPDATE OF c`,
      [ESTADOS_CON_MEDICO, id],
    );
    return r.rows.length > 0;
  },

  async buscarDetalle(id, db = pool) {
    const r = await db.query(`${SQL_SELECT_CITA} WHERE c.id = $1`, [id]);
    return r.rows[0] || null;
  },
};

module.exports = reassignmentRepository;
