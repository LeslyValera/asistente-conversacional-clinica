const pool = require("../config/database");
const { ESTADOS_CON_MEDICO, SQL_CITAS_AFECTADAS_WHERE } = require("./reassignment.repository");

const doctorsRepository = {
  async obtenerEstado(id, db = pool) {
    const r = await db.query("SELECT activo FROM Medicos WHERE id = $1", [id]);
    return r.rows[0] || null;
  },

  async listarActivos({ especialidad }, db = pool) {
    let q = `
      SELECT m.id, m.id_especialidad,
             m.nombres || ' ' || m.apellidos AS nombre_completo,
             e.nombre_especialidad AS especialidad
      FROM Medicos m
      JOIN Especialidades e ON m.id_especialidad = e.id
      WHERE m.activo = TRUE
    `;
    const params = [];
    if (especialidad) {
      q += " AND e.nombre_especialidad = $1";
      params.push(especialidad);
    }
    q += " ORDER BY nombre_completo ASC";
    const r = await db.query(q, params);
    return r.rows;
  },

  async listarActivosDeEspecialidad(nombreEspecialidad, db = pool) {
    const r = await db.query(
      `SELECT m.id, m.nombres, m.apellidos, e.id AS id_especialidad
         FROM Medicos m
         JOIN Especialidades e ON m.id_especialidad = e.id
        WHERE e.nombre_especialidad = $1
          AND m.activo = TRUE
        ORDER BY m.apellidos ASC, m.nombres ASC`,
      [nombreEspecialidad],
    );
    return r.rows;
  },

  async listarGestion({ estado, idEspecialidad, busqueda }, db = pool) {
    const condiciones = [];
    const params = [ESTADOS_CON_MEDICO];

    if (estado === "activos") condiciones.push("m.activo = TRUE");
    else if (estado === "inactivos") condiciones.push("m.activo = FALSE");

    if (idEspecialidad !== null) {
      params.push(idEspecialidad);
      condiciones.push(`m.id_especialidad = $${params.length}`);
    }

    if (busqueda) {
      params.push(`%${busqueda}%`);
      condiciones.push(
        `(m.nombres ILIKE $${params.length} OR m.apellidos ILIKE $${params.length}
          OR (m.nombres || ' ' || m.apellidos) ILIKE $${params.length})`,
      );
    }

    const r = await db.query(
      `SELECT m.id, m.nombres, m.apellidos, m.id_especialidad, e.nombre_especialidad,
              m.regimen_medico, m.cmp, m.telefono_contacto, m.activo, m.fecha_baja,
              (SELECT COUNT(*) FROM Citas c
               WHERE c.id_medico = m.id AND ${SQL_CITAS_AFECTADAS_WHERE})::int AS citas_futuras
       FROM Medicos m
       JOIN Especialidades e ON m.id_especialidad = e.id
       ${condiciones.length ? `WHERE ${condiciones.join(" AND ")}` : ""}
       ORDER BY m.apellidos ASC, m.nombres ASC`,
      params,
    );
    return r.rows;
  },

  async listarParaReasignacion(db = pool) {
    const r = await db.query(
      `SELECT m.id, m.nombres, m.apellidos, m.activo, m.id_especialidad, e.nombre_especialidad,
              (SELECT COUNT(*) FROM Citas c
               WHERE c.id_medico = m.id AND ${SQL_CITAS_AFECTADAS_WHERE})::int AS citas_afectadas
       FROM Medicos m
       JOIN Especialidades e ON m.id_especialidad = e.id
       ORDER BY m.activo ASC, m.apellidos ASC, m.nombres ASC`,
      [ESTADOS_CON_MEDICO],
    );
    return r.rows;
  },

  async buscarPorCmp(cmp, excluirId = null, db = pool) {
    const r = await db.query(
      "SELECT id, nombres, apellidos FROM Medicos WHERE cmp = $1 AND ($2::int IS NULL OR id <> $2)",
      [cmp, excluirId],
    );
    return r.rows[0] || null;
  },

  async crear({ id_especialidad, nombres, apellidos, regimen_medico, cmp, telefono_contacto }, db = pool) {
    const r = await db.query(
      `INSERT INTO Medicos (id_especialidad, nombres, apellidos, regimen_medico, cmp, telefono_contacto, activo)
       VALUES ($1, $2, $3, $4, $5, $6, TRUE)
       RETURNING id, nombres, apellidos, id_especialidad, regimen_medico, cmp, telefono_contacto, activo`,
      [id_especialidad, nombres, apellidos, regimen_medico, cmp, telefono_contacto],
    );
    return r.rows[0];
  },

  async bloquearParaEditar(id, db = pool) {
    const r = await db.query(
      `SELECT id, nombres, apellidos, id_especialidad, regimen_medico, cmp, telefono_contacto
       FROM Medicos WHERE id = $1 FOR UPDATE`,
      [id],
    );
    return r.rows[0] || null;
  },

  async actualizar(id, { nombres, apellidos, id_especialidad, regimen_medico, cmp, telefono_contacto }, db = pool) {
    await db.query(
      `UPDATE Medicos
       SET nombres = $1, apellidos = $2, id_especialidad = $3,
           regimen_medico = $4, cmp = $5, telefono_contacto = $6
       WHERE id = $7`,
      [nombres, apellidos, id_especialidad, regimen_medico, cmp, telefono_contacto, id],
    );
  },

  async esActivoDeEspecialidad(id, idEspecialidad, db = pool) {
    const r = await db.query(
      "SELECT 1 FROM Medicos WHERE id = $1 AND id_especialidad = $2 AND activo = TRUE",
      [id, idEspecialidad],
    );
    return r.rows.length > 0;
  },

  async buscarResumen(id, db = pool) {
    const r = await db.query("SELECT id, nombres, apellidos, id_especialidad FROM Medicos WHERE id = $1", [id]);
    return r.rows[0] || null;
  },

  async bloquearParaCambioEstado(id, db = pool) {
    const r = await db.query("SELECT id, nombres, apellidos, activo FROM Medicos WHERE id = $1 FOR UPDATE", [id]);
    return r.rows[0] || null;
  },

  async cambiarActivo(id, activo, db = pool) {
    await db.query(
      `UPDATE Medicos
       SET activo = $1,
           fecha_baja = CASE WHEN $1 THEN NULL ELSE CURRENT_TIMESTAMP END
       WHERE id = $2`,
      [activo, id],
    );
  },
};

module.exports = doctorsRepository;
