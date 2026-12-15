const pool = require("../config/database");

const ESTADOS_TERMINADOS = "('CONFIRMADA', 'NO_ASISTIO', 'CANCELADO')";

const SQL_CITA_CON_PACIENTE = `
  SELECT c.estado_cita, c.tarifa_aplicada, c.fecha_cita, c.hora_inicio_cita,
         p.nombres, p.dni, p.es_menor_edad, p.dni_apoderado,
         COALESCE(e.nombre_especialidad, c.servicio_soat) AS nombre_especialidad,
         m.nombres || ' ' || m.apellidos AS medico_nombre
  FROM Citas c
  JOIN Pacientes p     ON c.dni_paciente = p.dni
  LEFT JOIN Especialidades e ON c.id_especialidad = e.id
  LEFT JOIN Medicos m  ON c.id_medico = m.id
  WHERE c.id = $1 AND c.eliminado = FALSE
  FOR UPDATE OF c`;

const appointmentsRepository = {
  async buscarParaCoordinar(id, db = pool) {
    const r = await db.query(
      `SELECT c.estado_cita, c.tipo_paciente, c.tarifa_aplicada, c.id_especialidad,
              p.nombres, p.dni, p.es_menor_edad, p.dni_apoderado,
              COALESCE(e.nombre_especialidad, c.servicio_soat) AS nombre_especialidad
       FROM Citas c
       JOIN Pacientes p     ON c.dni_paciente = p.dni
       LEFT JOIN Especialidades e ON c.id_especialidad = e.id
       WHERE c.id = $1 AND c.eliminado = FALSE
       FOR UPDATE OF c`,
      [id],
    );
    return r.rows[0] || null;
  },

  async coordinar(
    { id, estado, idMedico, fechaCita, horaInicio, horaFin, observaciones, coordinadoPor, companiaSeguro, numeroPoliza, placaVehiculo },
    db = pool,
  ) {
    await db.query(
      `UPDATE Citas
       SET estado_cita      = $1,
           id_medico        = $2,
           fecha_cita       = $3,
           hora_inicio_cita = $4,
           hora_fin_cita    = $5,
           observaciones    = COALESCE($6, observaciones),
           coordinado_por   = $7,
           compania_seguro  = COALESCE($8, compania_seguro),
           numero_poliza    = COALESCE($9, numero_poliza),
           placa_vehiculo   = COALESCE($10, placa_vehiculo)
       WHERE id = $11`,
      [estado, idMedico, fechaCita, horaInicio, horaFin, observaciones, coordinadoPor, companiaSeguro, numeroPoliza, placaVehiculo, id],
    );
  },

  async buscarConPacienteParaActualizar(id, db = pool) {
    const r = await db.query(SQL_CITA_CON_PACIENTE, [id]);
    return r.rows[0] || null;
  },

  async buscarEsperandoEleccionPago(dniPaciente, db = pool) {
    const r = await db.query(
      `SELECT c.id, c.estado_cita, c.tarifa_aplicada, c.fecha_cita, c.hora_inicio_cita,
              c.id_medico,
              p.nombres, COALESCE(e.nombre_especialidad, c.servicio_soat) AS nombre_especialidad
       FROM Citas c
       JOIN Pacientes p     ON c.dni_paciente = p.dni
       LEFT JOIN Especialidades e ON c.id_especialidad = e.id
       WHERE c.dni_paciente = $1 AND c.estado_cita = 'PENDIENTE_ELECCION_PAGO'
       ORDER BY c.id DESC LIMIT 1`,
      [dniPaciente],
    );
    return r.rows[0] || null;
  },

  async registrarCanalPago({ id, estado, canal }, db = pool) {
    await db.query(
      `UPDATE Citas
       SET estado_cita = $1,
           canal_pago = $2,
           fecha_limite_pago = CASE WHEN $3::boolean THEN CURRENT_TIMESTAMP + INTERVAL '24 hours' ELSE NULL END
       WHERE id = $4`,
      [estado, canal, canal === "digital", id],
    );
  },

  async aprobarCarta({ id, numeroAutorizacion, aprobadoPor }, db = pool) {
    await db.query(
      `UPDATE Citas
       SET estado_cita         = 'CITA_COORDINADA',
           numero_autorizacion = $1,
           aprobado_por        = $2
       WHERE id = $3`,
      [numeroAutorizacion, aprobadoPor, id],
    );
  },

  async buscarParaRechazo(id, db = pool) {
    const r = await db.query(
      `SELECT c.estado_cita, c.dni_paciente, p.nombres, p.es_menor_edad, p.dni_apoderado
       FROM Citas c JOIN Pacientes p ON c.dni_paciente = p.dni
       WHERE c.id = $1 AND c.eliminado = FALSE`,
      [id],
    );
    return r.rows[0] || null;
  },

  async rechazarCarta({ id, motivo }, db = pool) {
    await db.query(
      `UPDATE Citas SET estado_cita = 'CANCELADO', observaciones = $1, origen_cancelacion = 'ASEGURADORA' WHERE id = $2`,
      [motivo, id],
    );
  },

  async confirmarPagoPresencial({ id, confirmadoPor }, db = pool) {
    const r = await db.query(
      `UPDATE Citas
       SET pago_confirmado = TRUE,
           canal_pago = 'presencial',
           pago_confirmado_por = $1,
           pago_confirmado_fecha = CURRENT_TIMESTAMP
       WHERE id = $2 AND eliminado = FALSE AND estado_cita = 'CITA_COORDINADA'
         AND tipo_paciente = 'Particular' AND pago_confirmado = FALSE
       RETURNING id, dni_paciente, pago_confirmado`,
      [confirmadoPor, id],
    );
    return r.rows[0] || null;
  },

  async buscarParaEditar(id, db = pool) {
    const r = await db.query(
      `SELECT c.id, c.dni_paciente, c.estado_cita, c.id_especialidad, c.id_medico,
              TO_CHAR(c.fecha_cita, 'YYYY-MM-DD') AS fecha_cita, c.hora_inicio_cita,
              p.nombres, p.es_menor_edad, p.dni_apoderado,
              COALESCE(e.nombre_especialidad, c.servicio_soat) AS nombre_especialidad
       FROM Citas c
       JOIN Pacientes p ON c.dni_paciente = p.dni
       LEFT JOIN Especialidades e ON c.id_especialidad = e.id
       WHERE c.id = $1 AND c.eliminado = FALSE`,
      [id],
    );
    return r.rows[0] || null;
  },

  async reprogramar({ id, idMedico, fechaCita, horaInicio, horaFin, observaciones }, db = pool) {
    await db.query(
      `UPDATE Citas
       SET id_medico = COALESCE($1, id_medico),
           fecha_cita = COALESCE($2, fecha_cita),
           hora_inicio_cita = COALESCE($3, hora_inicio_cita),
           hora_fin_cita = COALESCE($4, hora_fin_cita),
           observaciones = COALESCE($5, observaciones)
       WHERE id = $6`,
      [idMedico, fechaCita, horaInicio, horaFin, observaciones, id],
    );
  },

  async listar({ estado }, db = pool) {
    let q = `
      SELECT c.id, c.dni_paciente,
             p.nombres, p.apellidos, p.es_menor_edad, p.dni_apoderado,
             COALESCE(e.nombre_especialidad, c.servicio_soat) AS nombre_especialidad,
             c.tipo_paciente, c.preferencia_horaria, c.estado_cita,
             c.fecha_cita, c.hora_inicio_cita, c.hora_fin_cita,
             c.tarifa_aplicada, c.canal_pago, c.numero_autorizacion,
             c.numero_poliza, c.placa_vehiculo, c.compania_seguro,
             c.fecha_orden_medica, c.id_cita_madre, c.observaciones,
             c.pago_confirmado, c.id_medico, c.fecha_registro,
             COALESCE(m.nombres || ' ' || m.apellidos, NULL) AS medico_nombre,
             c.id_medico_preferido,
             mp.nombres || ' ' || mp.apellidos AS medico_preferido_nombre,
             (SELECT ct.telefono FROM Contactos_Telefonicos ct
              WHERE ct.dni_paciente = c.dni_paciente
              ORDER BY ct.fecha_registro DESC LIMIT 1) AS telefono_paciente
      FROM Citas c
      JOIN Pacientes p    ON c.dni_paciente = p.dni
      LEFT JOIN Especialidades e ON c.id_especialidad = e.id
      LEFT JOIN Medicos m  ON c.id_medico = m.id
      LEFT JOIN Medicos mp ON c.id_medico_preferido = mp.id
    `;
    const params = [];
    if (estado === "HISTORIAL") {
      q += ` WHERE c.estado_cita IN ${ESTADOS_TERMINADOS}`;
      q += " ORDER BY c.fecha_cita DESC NULLS LAST, c.hora_inicio_cita DESC NULLS LAST, c.id DESC LIMIT 500";
    } else {
      q += " WHERE c.eliminado = FALSE";
      if (estado) {
        q += " AND c.estado_cita = $1";
        params.push(estado);
      }
      q += " ORDER BY c.fecha_registro ASC";
    }
    const r = await db.query(q, params);
    return r.rows;
  },

  async expirarPagosVencidos(db = pool) {
    const r = await db.query(
      `UPDATE Citas
       SET estado_cita = 'PAGO_EXPIRADO'
       WHERE estado_cita = 'PENDIENTE_PAGO'
         AND (
           (fecha_limite_pago IS NOT NULL AND fecha_limite_pago < CURRENT_TIMESTAMP)
           OR
           (fecha_limite_pago IS NULL AND canal_pago = 'digital'
            AND fecha_registro < CURRENT_TIMESTAMP - INTERVAL '24 hours')
         )
       RETURNING id, dni_paciente, fecha_cita, hora_inicio_cita`,
    );
    return r.rows;
  },

  async tieneCitaEnReasignacion(dniPaciente, db = pool) {
    const r = await db.query(
      `SELECT id FROM Citas
       WHERE dni_paciente = $1 AND estado_cita = 'PENDIENTE_REASIGNACION' AND eliminado = FALSE
       LIMIT 1`,
      [dniPaciente],
    );
    return r.rows.length > 0;
  },

  async buscarPagoPorRegenerar(dniPaciente, db = pool) {
    const r = await db.query(
      `SELECT c.id, c.id_medico, c.fecha_cita, c.hora_inicio_cita, c.tarifa_aplicada,
              c.estado_cita AS estado_cita_actual, COALESCE(e.nombre_especialidad, c.servicio_soat) AS nombre_especialidad,
              p.nombres, m.activo AS medico_activo
       FROM Citas c
       JOIN Pacientes p ON c.dni_paciente = p.dni
       LEFT JOIN Especialidades e ON c.id_especialidad = e.id
       LEFT JOIN Medicos m ON c.id_medico = m.id
       WHERE c.dni_paciente = $1 AND c.estado_cita IN ('PAGO_EXPIRADO', 'PENDIENTE_PAGO')
         AND c.eliminado = FALSE
       ORDER BY c.id DESC LIMIT 1`,
      [dniPaciente],
    );
    return r.rows[0] || null;
  },

  async reactivarPago(id, db = pool) {
    await db.query(
      `UPDATE Citas
       SET estado_cita = 'PENDIENTE_PAGO',
           fecha_limite_pago = CURRENT_TIMESTAMP + INTERVAL '24 hours'
       WHERE id = $1`,
      [id],
    );
  },

  async existeCruceHorario({ idMedico, fechaCita, horaInicio, excluirId = null }, db = pool) {
    const r = await db.query(
      `SELECT 1 FROM Citas
       WHERE id_medico = $1 AND fecha_cita = $2 AND hora_inicio_cita = $3
         AND ($4::int IS NULL OR id <> $4::int)
         AND eliminado = FALSE
         AND estado_cita NOT IN ('CANCELADO', 'PAGO_EXPIRADO', 'NO_ASISTIO')
       LIMIT 1`,
      [idMedico, fechaCita, horaInicio, excluirId],
    );
    return r.rows.length > 0;
  },

  async buscarCancelable(id, db = pool) {
    const r = await db.query(
      `SELECT c.id, c.dni_paciente, c.estado_cita, c.fecha_cita, c.hora_inicio_cita,
              c.canal_pago, c.pago_confirmado, c.tipo_paciente,
              p.nombres, p.es_menor_edad, p.dni_apoderado,
              COALESCE(e.nombre_especialidad, c.servicio_soat) AS nombre_especialidad
       FROM Citas c
       JOIN Pacientes p ON c.dni_paciente = p.dni
       LEFT JOIN Especialidades e ON c.id_especialidad = e.id
       WHERE c.id = $1 AND c.eliminado = FALSE
         AND c.estado_cita NOT IN ${ESTADOS_TERMINADOS}
       FOR UPDATE OF c`,
      [id],
    );
    return r.rows[0] || null;
  },

  async marcarCancelada({ id, eliminadoPor, motivo, origen }, db = pool) {
    await db.query(
      `UPDATE Citas
       SET eliminado = TRUE,
           eliminado_por = $1,
           eliminado_fecha = CURRENT_TIMESTAMP,
           motivo_eliminacion = $2,
           estado_cita = 'CANCELADO',
           origen_cancelacion = $3,
           estado_previo_reasignacion = NULL,
           fecha_envio_reasignacion = NULL
       WHERE id = $4`,
      [eliminadoPor, motivo, origen, id],
    );
  },

  async cambiarEstado(id, estado, db = pool) {
    await db.query("UPDATE Citas SET estado_cita = $1 WHERE id = $2", [estado, id]);
  },

  async guardarEnlacePago({ id, token, linkMp }, db = pool) {
    await db.query(
      `UPDATE Citas
         SET token_pago        = $1,
             link_mp_real      = $2,
             token_pago_expira = CURRENT_TIMESTAMP + INTERVAL '2 hours'
       WHERE id = $3`,
      [token, linkMp, id],
    );
  },

  async buscarPorTokenPago(token, db = pool) {
    const r = await db.query(
      `SELECT c.estado_cita, c.link_mp_real, c.token_pago_expira, c.pago_confirmado
       FROM Citas c
       WHERE c.token_pago = $1 AND c.eliminado = FALSE`,
      [token],
    );
    return r.rows[0] || null;
  },

  async buscarPendienteDePagoDigital(dniPaciente, db = pool) {
    const r = await db.query(
      `SELECT c.id, c.estado_cita, c.tarifa_aplicada, c.fecha_cita,
              c.hora_inicio_cita, c.dni_paciente,
              COALESCE(e.nombre_especialidad, c.servicio_soat) AS nombre_especialidad,
              m.nombres AS medico_nombres, m.apellidos AS medico_apellidos
       FROM Citas c
       LEFT JOIN Especialidades e ON c.id_especialidad = e.id
       LEFT JOIN Medicos m ON c.id_medico = m.id
       WHERE c.dni_paciente = $1
         AND c.eliminado = FALSE
         AND (
           c.estado_cita IN ('PENDIENTE_PAGO', 'PENDIENTE_ELECCION_PAGO')
           OR (c.estado_cita = 'PENDIENTE_REASIGNACION'
               AND c.estado_previo_reasignacion IN ('PENDIENTE_PAGO', 'PENDIENTE_ELECCION_PAGO')
               AND c.pago_confirmado = FALSE)
         )
       ORDER BY c.id DESC
       LIMIT 1`,
      [dniPaciente],
    );
    return r.rows[0] || null;
  },

  async confirmarPagoDigitalEnReasignacion(id, db = pool) {
    await db.query(
      `UPDATE Citas
       SET pago_confirmado = TRUE, canal_pago = 'digital', pago_confirmado_fecha = CURRENT_TIMESTAMP,
           estado_previo_reasignacion = 'CITA_COORDINADA'
       WHERE id = $1`,
      [id],
    );
  },

  async confirmarPagoDigital(id, estado, db = pool) {
    await db.query(
      `UPDATE Citas
       SET estado_cita = $1, pago_confirmado = TRUE, canal_pago = 'digital',
           pago_confirmado_fecha = CURRENT_TIMESTAMP
       WHERE id = $2`,
      [estado, id],
    );
  },

  async buscarUltimaDeFamilia(dnis, estados, db = pool) {
    const r = await db.query(
      `SELECT id, dni_paciente, estado_cita FROM Citas
       WHERE dni_paciente = ANY($1::varchar[]) AND estado_cita = ANY($2::varchar[]) AND eliminado = FALSE
       ORDER BY id DESC LIMIT 1`,
      [dnis, estados],
    );
    return r.rows[0] || null;
  },

  async buscarActivaDePaciente(dniPaciente, db = pool) {
    const r = await db.query(
      `SELECT id, estado_cita FROM Citas
       WHERE dni_paciente = $1 AND estado_cita NOT IN ('CONFIRMADA','NO_ASISTIO','CANCELADO')
       ORDER BY id DESC LIMIT 1`,
      [dniPaciente],
    );
    return r.rows[0] || null;
  },

  async buscarCitaMadreSoat(dniPaciente, db = pool) {
    const r = await db.query(
      `SELECT id FROM Citas
       WHERE dni_paciente = $1 AND tipo_paciente = 'Seguro SOAT'
         AND estado_cita IN ('CONFIRMADA', 'NO_ASISTIO', 'CITA_COORDINADA')
       ORDER BY id DESC LIMIT 1`,
      [dniPaciente],
    );
    return r.rows[0]?.id ?? null;
  },

  async crear(
    { dni, idEspecialidad, tipoPaciente, preferenciaHoraria, tarifaAplicada, estado, numeroPoliza, placaVehiculo, companiaSeguro, servicioSoat, fechaOrdenMedica, idCitaMadre, idMedicoPreferido = null },
    db = pool,
  ) {
    const r = await db.query(
      `INSERT INTO Citas
         (dni_paciente, id_especialidad, id_medico, tipo_paciente,
          preferencia_horaria, tarifa_aplicada, estado_cita,
          numero_poliza, placa_vehiculo, compania_seguro, servicio_soat,
          fecha_orden_medica, id_cita_madre, id_medico_preferido)
       VALUES ($1, $2, NULL, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
       RETURNING id`,
      [dni, idEspecialidad, tipoPaciente, preferenciaHoraria, tarifaAplicada, estado, numeroPoliza, placaVehiculo, companiaSeguro, servicioSoat, fechaOrdenMedica, idCitaMadre, idMedicoPreferido],
    );
    return r.rows[0].id;
  },
};

module.exports = appointmentsRepository;
