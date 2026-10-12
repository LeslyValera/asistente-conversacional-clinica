const pool = require("../config/database");

const SELECT_BASE = `
  SELECT sp.id, sp.dni_paciente, sp.nombres, sp.telefono, sp.estado, sp.notas,
         sp.fecha_registro, sp.fecha_cierre,
         TO_CHAR((sp.fecha_registro AT TIME ZONE current_setting('TimeZone')) AT TIME ZONE 'America/Lima', 'YYYY-MM-DD HH24:MI') AS registrada,
         TO_CHAR((sp.fecha_cierre AT TIME ZONE current_setting('TimeZone')) AT TIME ZONE 'America/Lima', 'YYYY-MM-DD HH24:MI') AS cerrada,
         (LOCALTIMESTAMP::date - sp.fecha_registro::date) AS dias_espera,
         sp.id_especialidad, COALESCE(e.nombre_especialidad, sp.especialidad_solicitada) AS especialidad,
         (sp.id_especialidad IS NULL) AS fuera_de_catalogo,
         sp.id_usuario_atendio, u.nombre_completo AS atendido_por
    FROM Solicitudes_Pendientes sp
    LEFT JOIN Especialidades e ON sp.id_especialidad = e.id
    LEFT JOIN Usuarios u ON sp.id_usuario_atendio = u.id`;

const pendingRequestsRepository = {
  async listar({ estado, todas, estadosAbiertos, idEspecialidad }, db = pool) {
    const filtros = [];
    const params = [];

    if (estado) {
      params.push(estado);
      filtros.push(`sp.estado = $${params.length}`);
    } else if (!todas) {
      filtros.push(`sp.estado = ANY('{${estadosAbiertos.join(",")}}')`);
    }

    if (idEspecialidad) {
      params.push(idEspecialidad);
      filtros.push(`sp.id_especialidad = $${params.length}`);
    }

    const where = filtros.length ? `WHERE ${filtros.join(" AND ")}` : "";
    const r = await db.query(`${SELECT_BASE} ${where} ORDER BY sp.fecha_registro DESC LIMIT 300`, params);
    return r.rows;
  },

  async demandaPorEspecialidad(estados, db = pool) {
    const r = await db.query(
      `SELECT COALESCE(e.nombre_especialidad, sp.especialidad_solicitada) AS especialidad,
              BOOL_OR(sp.id_especialidad IS NULL) AS fuera_de_catalogo,
              COUNT(*)::int AS total
         FROM Solicitudes_Pendientes sp
         LEFT JOIN Especialidades e ON sp.id_especialidad = e.id
        WHERE sp.estado = ANY($1)
        GROUP BY 1 ORDER BY total DESC, 1 ASC`,
      [estados],
    );
    return r.rows;
  },

  async obtenerEstado(id, db = pool) {
    const r = await db.query("SELECT estado, dni_paciente FROM Solicitudes_Pendientes WHERE id = $1", [id]);
    return r.rows[0] || null;
  },

  async actualizar(id, { estado, notas, idUsuario, cierra }, db = pool) {
    const r = await db.query(
      `UPDATE Solicitudes_Pendientes
          SET estado = $1,
              notas = COALESCE($2, notas),
              id_usuario_atendio = $3,
              fecha_cierre = CASE WHEN $4 THEN CURRENT_TIMESTAMP ELSE NULL END
        WHERE id = $5
        RETURNING id`,
      [estado, notas, idUsuario, cierra, id],
    );
    return r.rows.length > 0;
  },

  async obtener(id, db = pool) {
    const r = await db.query(`${SELECT_BASE} WHERE sp.id = $1`, [id]);
    return r.rows[0];
  },

  async crear({ dniPaciente, nombres, telefono, idEspecialidad, especialidadSolicitada = null, idSesion }, db = pool) {
    const r = await db.query(
      `INSERT INTO Solicitudes_Pendientes
         (dni_paciente, nombres, telefono, id_especialidad, especialidad_solicitada, id_sesion)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT DO NOTHING
       RETURNING id`,
      [dniPaciente, nombres, telefono, idEspecialidad, especialidadSolicitada, idSesion],
    );
    return r.rows[0]?.id ?? null;
  },
};

module.exports = pendingRequestsRepository;
