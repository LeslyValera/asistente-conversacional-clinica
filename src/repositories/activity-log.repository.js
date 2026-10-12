const pool = require("../config/database");

const MINUTOS_INACTIVIDAD = 30;

const SQL_BASE = `
  WITH p AS (
    SELECT
      ($1::date::timestamp AT TIME ZONE 'America/Lima') AT TIME ZONE current_setting('TimeZone') AS inicio,
      (($3::date + 1)::timestamp AT TIME ZONE 'America/Lima') AT TIME ZONE current_setting('TimeZone') AS fin,
      TO_CHAR($1::date, 'YYYY-MM-DD') AS desde,
      TO_CHAR($3::date, 'YYYY-MM-DD') AS hasta,
      LOCALTIMESTAMP - make_interval(mins => ${MINUTOS_INACTIVIDAD}) AS corte_inactividad
  ),
  citas_periodo AS (
    SELECT c.id, c.id_especialidad, c.tipo_paciente, c.tarifa_aplicada, c.fecha_registro, c.id_medico,
           COALESCE(e.nombre_especialidad, c.servicio_soat) AS especialidad
    FROM Citas c
    LEFT JOIN Especialidades e ON c.id_especialidad = e.id, p
    WHERE c.fecha_registro >= p.inicio AND c.fecha_registro < p.fin
      AND ($2::int IS NULL OR c.id_especialidad = $2::int)
  ),
  solicitudes_periodo AS (
    SELECT sp.id, sp.id_especialidad, sp.estado, sp.fecha_registro,
           COALESCE(e.nombre_especialidad, sp.especialidad_solicitada) AS especialidad,
           (sp.id_especialidad IS NULL) AS fuera_de_catalogo
    FROM Solicitudes_Pendientes sp
    LEFT JOIN Especialidades e ON sp.id_especialidad = e.id, p
    WHERE sp.fecha_registro >= p.inicio AND sp.fecha_registro < p.fin
      AND ($2::int IS NULL OR sp.id_especialidad = $2::int)
  ),
  solicitudes_resueltas AS (
    SELECT sp.id, sp.id_especialidad, sp.fecha_cierre, sp.notas,
           COALESCE(e.nombre_especialidad, sp.especialidad_solicitada) AS especialidad
    FROM Solicitudes_Pendientes sp
    LEFT JOIN Especialidades e ON sp.id_especialidad = e.id, p
    WHERE sp.estado = 'RESUELTO'
      AND sp.fecha_cierre >= p.inicio AND sp.fecha_cierre < p.fin
      AND ($2::int IS NULL OR sp.id_especialidad = $2::int)
  ),
  pagos_periodo AS (
    SELECT DISTINCT ON (l.id_cita, l.tipo_evento)
           l.id_cita, l.tipo_evento, l.fecha_evento, l.estado_anterior, l.estado_nuevo,
           c.tarifa_aplicada, c.id_especialidad,
           COALESCE(e.nombre_especialidad, c.servicio_soat) AS especialidad
    FROM Logs_Auditoria l
    JOIN Citas c ON c.id = l.id_cita
    LEFT JOIN Especialidades e ON c.id_especialidad = e.id, p
    WHERE l.tipo_evento IN ('PAGO_DIGITAL_CONFIRMADO', 'PAGO_PRESENCIAL_CONFIRMADO')
      AND l.fecha_evento >= p.inicio AND l.fecha_evento < p.fin
      AND ($2::int IS NULL OR c.id_especialidad = $2::int)
    ORDER BY l.id_cita, l.tipo_evento, l.fecha_evento
  ),
  cartas_periodo AS (
    SELECT l.id_cita, l.fecha_evento, l.estado_anterior, l.estado_nuevo,
           c.observaciones, c.id_especialidad,
           COALESCE(e.nombre_especialidad, c.servicio_soat) AS especialidad
    FROM Logs_Auditoria l
    JOIN Citas c ON c.id = l.id_cita
    LEFT JOIN Especialidades e ON c.id_especialidad = e.id, p
    WHERE l.tipo_evento = 'RECHAZAR_CARTA_SEGURO'
      AND l.fecha_evento >= p.inicio AND l.fecha_evento < p.fin
      AND ($2::int IS NULL OR c.id_especialidad = $2::int)
  ),
  cierres_periodo AS (
    SELECT l.id_cita, l.tipo_evento, l.fecha_evento, l.estado_anterior, l.estado_nuevo,
           c.tipo_paciente, c.id_especialidad, c.motivo_eliminacion,
           COALESCE(e.nombre_especialidad, c.servicio_soat) AS especialidad
    FROM Logs_Auditoria l
    JOIN Citas c ON c.id = l.id_cita
    LEFT JOIN Especialidades e ON c.id_especialidad = e.id, p
    WHERE l.estado_nuevo IN ('CANCELADO', 'NO_ASISTIO')
      AND l.fecha_evento >= p.inicio AND l.fecha_evento < p.fin
      AND ($2::int IS NULL OR c.id_especialidad = $2::int)
  ),
  incidencias_periodo AS (
    SELECT i.id, i.tipo, i.paso_sesion, i.fecha, i.mensaje, i.codigo
    FROM Incidencias i, p
    WHERE i.fecha >= p.inicio AND i.fecha < p.fin
      AND $2::int IS NULL
  ),
  sesiones_periodo AS (
    SELECT s.id_sesion, s.estado, s.session_start, s.session_end, s.paso_final
    FROM v_logs_sesiones s, p
    WHERE s.session_start >= p.inicio AND s.session_start < p.fin
      AND s.estado IN ('SENDING', 'READ')
      AND s.session_end < p.corte_inactividad
  )`;

function aLima(columna) {
  return `TO_CHAR((${columna} AT TIME ZONE current_setting('TimeZone')) AT TIME ZONE 'America/Lima', 'YYYY-MM-DD"T"HH24:MI')`;
}

const activityLogRepository = {
  MINUTOS_INACTIVIDAD,

  async resumen(params, db = pool) {
    const r = await db.query(
      `${SQL_BASE}
      SELECT
        (SELECT desde FROM p) AS desde,
        (SELECT hasta FROM p) AS hasta,
        (SELECT COUNT(*) FROM citas_periodo)::int AS citas_agendadas,
        (SELECT COALESCE(SUM(tarifa_aplicada), 0) FROM (
           SELECT DISTINCT ON (id_cita) id_cita, tarifa_aplicada FROM pagos_periodo
        ) x)::numeric(12,2) AS ingresos,
        (SELECT COUNT(*) FROM pagos_periodo WHERE tipo_evento = 'PAGO_DIGITAL_CONFIRMADO')::int AS pagos_en_linea,
        (SELECT COUNT(*) FROM solicitudes_resueltas)::int AS solicitudes_resueltas,
        (SELECT especialidad FROM citas_periodo WHERE especialidad IS NOT NULL
         GROUP BY especialidad ORDER BY COUNT(*) DESC, especialidad ASC LIMIT 1) AS especialidad_top,
        CASE WHEN $2::int IS NULL THEN
          (SELECT COUNT(*) FROM sesiones_periodo WHERE estado = 'SENDING')::int END AS sin_respuesta,
        CASE WHEN $2::int IS NULL THEN
          (SELECT COUNT(*) FROM sesiones_periodo WHERE estado = 'READ')::int END AS abandonadas,
        (SELECT COUNT(*) FROM solicitudes_periodo)::int AS sin_cobertura,
        (SELECT COUNT(*) FROM solicitudes_periodo WHERE estado = 'PENDIENTE')::int AS solicitudes_sin_atender,
        (SELECT COUNT(*) FROM solicitudes_periodo WHERE fuera_de_catalogo)::int AS no_ofrecidas,
        (SELECT COUNT(*) FROM cartas_periodo)::int AS cartas_rechazadas,
        (SELECT COUNT(*) FROM cierres_periodo WHERE estado_nuevo = 'CANCELADO')::int AS cancelaciones,
        (SELECT COUNT(*) FROM cierres_periodo WHERE estado_nuevo = 'NO_ASISTIO')::int AS inasistencias,
        CASE WHEN $2::int IS NULL THEN
          (SELECT COUNT(*) FROM incidencias_periodo)::int END AS incidencias,
        CASE WHEN $2::int IS NULL THEN
          (SELECT COUNT(*) FROM incidencias_periodo WHERE tipo = 'DESCONOCIDO')::int END AS incidencias_sin_clasificar`,
      params,
    );
    return r.rows[0];
  },

  async eventos(params, db = pool) {
    const r = await db.query(
      `${SQL_BASE}
      SELECT * FROM (
        SELECT 'cita_agendada' AS tipo, 'good' AS tono, fecha_registro AS orden,
               ${aLima("fecha_registro")} AS fecha,
               id AS id_cita, especialidad, id_especialidad,
               NULL AS estado_anterior,
               CASE WHEN tipo_paciente = 'Seguro SOAT' THEN 'PENDIENTE_CARTA' ELSE 'PENDIENTE_COORDINACION' END AS estado_nuevo,
               tipo_paciente, tarifa_aplicada, NULL::text AS detalle
        FROM citas_periodo
        UNION ALL
        SELECT CASE WHEN fuera_de_catalogo THEN 'no_ofrecida' ELSE 'sin_cobertura' END,
               'crit', fecha_registro, ${aLima("fecha_registro")},
               NULL, especialidad, id_especialidad, NULL, estado, NULL, NULL,
               'La secretaría debe buscar un especialista y contactar al paciente'
        FROM solicitudes_periodo
        UNION ALL
        SELECT 'solicitud_resuelta', 'good', fecha_cierre, ${aLima("fecha_cierre")},
               NULL, especialidad, id_especialidad, 'PENDIENTE', 'RESUELTO', NULL, NULL, notas
        FROM solicitudes_resueltas
        UNION ALL
        SELECT 'pago_confirmado', 'good', fecha_evento, ${aLima("fecha_evento")},
               id_cita, especialidad, id_especialidad, estado_anterior, estado_nuevo, NULL, tarifa_aplicada,
               CASE WHEN tipo_evento = 'PAGO_DIGITAL_CONFIRMADO' THEN 'Mercado Pago' ELSE 'Caja' END
        FROM pagos_periodo
        UNION ALL
        SELECT 'carta_rechazada', 'crit', fecha_evento, ${aLima("fecha_evento")},
               id_cita, especialidad, id_especialidad, estado_anterior, estado_nuevo, 'Seguro SOAT', NULL, observaciones
        FROM cartas_periodo
        UNION ALL
        SELECT CASE WHEN estado_nuevo = 'CANCELADO' THEN 'cancelacion' ELSE 'inasistencia' END,
               'warn', fecha_evento, ${aLima("fecha_evento")},
               id_cita, especialidad, id_especialidad, estado_anterior, estado_nuevo,
               tipo_paciente, NULL, motivo_eliminacion
        FROM cierres_periodo
        UNION ALL
        SELECT 'incidencia', 'crit', fecha, ${aLima("fecha")},
               NULL, NULL, NULL, NULL, tipo, NULL, NULL,
               COALESCE(paso_sesion, 'sin paso') || ' · ' || COALESCE(mensaje, 'sin detalle')
        FROM incidencias_periodo
        UNION ALL
        SELECT CASE WHEN estado = 'SENDING' THEN 'sin_respuesta' ELSE 'abandonada' END,
               CASE WHEN estado = 'SENDING' THEN 'crit' ELSE 'warn' END,
               session_end, ${aLima("session_end")},
               NULL, NULL, NULL, NULL, NULL, NULL, NULL, paso_final
        FROM sesiones_periodo
        WHERE $2::int IS NULL
      ) ev
      ORDER BY orden DESC
      LIMIT 300`,
      params,
    );
    return r.rows;
  },

  async embudo(params, db = pool) {
    const r = await db.query(
      `${SQL_BASE},
      sesiones_cerradas AS (
        SELECT s.id_sesion, s.estado, s.paso_final
        FROM v_logs_sesiones s, p
        WHERE s.session_start >= p.inicio AND s.session_start < p.fin
          AND (s.estado = 'DELIVERED' OR s.session_end < p.corte_inactividad)
      ),
      avance AS (
        SELECT l.id_sesion,
               MAX(CASE
                 WHEN l.paso_sesion = 'esperando_preferencia_horaria' THEN 5
                 WHEN l.paso_sesion IN ('esperando_especialidad', 'elegir_especialidad_sugerida', 'confirmar_especialidad', 'confirmar_medicos',
                                        'confirmar_solicitud', 'esperando_servicio_soat', 'confirmar_servicio_soat') THEN 4
                 WHEN l.paso_sesion IN ('esperando_compania_seguro', 'confirmar_aseguradora', 'esperando_placa_vehiculo',
                                        'confirmar_placa', 'esperando_fecha_orden', 'confirmar_fecha_orden') THEN 3
                 WHEN l.paso_sesion IN ('esperando_dni', 'esperando_dni_apoderado', 'confirmar_aviso_paciente',
                                        'confirmar_paciente_conocido', 'elegir_paciente_familiar') THEN 2
                 ELSE 1
               END) AS nivel
        FROM Logs_WhatsApp l
        JOIN sesiones_cerradas sc ON sc.id_sesion = l.id_sesion
        WHERE l.direccion = 'IN'
        GROUP BY l.id_sesion
      ),
      abandono AS (
        SELECT paso_final, COUNT(*)::int AS total
        FROM sesiones_cerradas
        WHERE estado = 'READ' AND paso_final IS NOT NULL
        GROUP BY paso_final
        ORDER BY total DESC, paso_final ASC
        LIMIT 1
      )
      SELECT
        COUNT(*)::int AS escribieron,
        COUNT(*) FILTER (WHERE sc.estado <> 'SENDING')::int AS recibieron_respuesta,
        COUNT(*) FILTER (WHERE sc.estado = 'DELIVERED' OR COALESCE(a.nivel, 0) >= 2)::int AS llegaron_dni,
        COUNT(*) FILTER (WHERE sc.estado = 'DELIVERED' OR COALESCE(a.nivel, 0) >= 4)::int AS llegaron_especialidad,
        COUNT(*) FILTER (WHERE sc.estado = 'DELIVERED' OR COALESCE(a.nivel, 0) >= 5)::int AS llegaron_horario,
        COUNT(*) FILTER (WHERE sc.estado = 'DELIVERED')::int AS agendaron,
        (SELECT COUNT(*) FROM v_logs_sesiones s, p
         WHERE s.session_start >= p.inicio AND s.session_start < p.fin
           AND s.estado <> 'DELIVERED' AND s.session_end >= p.corte_inactividad)::int AS en_curso,
        (SELECT paso_final FROM abandono) AS paso_mas_abandonado,
        (SELECT total FROM abandono) AS abandonos_en_ese_paso
      FROM sesiones_cerradas sc
      LEFT JOIN avance a ON a.id_sesion = sc.id_sesion`,
      params,
    );
    return r.rows[0];
  },

  async especialidadesNoOfrecidas(params, db = pool) {
    const r = await db.query(
      `${SQL_BASE}
      SELECT especialidad, COUNT(*)::int AS total
      FROM solicitudes_periodo
      WHERE fuera_de_catalogo
      GROUP BY especialidad
      ORDER BY total DESC, especialidad ASC`,
      params,
    );
    return r.rows;
  },

  async citasEsperandoFecha(idEspecialidad, db = pool) {
    const r = await db.query(
      `SELECT COUNT(*) OVER ()::int AS total,
              (LOCALTIMESTAMP::date - c.fecha_registro::date)::int AS dias,
              e.nombre_especialidad AS especialidad,
              mp.nombres || ' ' || mp.apellidos AS medico_preferido
       FROM Citas c
       JOIN Especialidades e ON c.id_especialidad = e.id
       LEFT JOIN Medicos mp ON c.id_medico_preferido = mp.id
       WHERE c.estado_cita = 'PENDIENTE_COORDINACION'
         AND c.eliminado = FALSE
         AND c.fecha_registro < LOCALTIMESTAMP - INTERVAL '1 day'
         AND ($1::int IS NULL OR c.id_especialidad = $1::int)
       ORDER BY c.fecha_registro ASC
       LIMIT 1`,
      [idEspecialidad],
    );
    return r.rows[0] || { total: 0 };
  },

  async incidenciasPorTipo(params, db = pool) {
    const r = await db.query(
      `${SQL_BASE}
      SELECT tipo, COUNT(*)::int AS total
      FROM incidencias_periodo
      GROUP BY tipo
      ORDER BY total DESC, tipo ASC`,
      params,
    );
    return r.rows;
  },
};

module.exports = activityLogRepository;
