const pool = require("../config/database");

const ESTADOS_PROGRAMADAS = [
  "PENDIENTE_ELECCION_PAGO",
  "PENDIENTE_PAGO",
  "PAGO_EXPIRADO",
  "PENDIENTE_APROBACION_CARTA",
  "CITA_COORDINADA",
  "PENDIENTE_REASIGNACION",
];
const ESTADOS_SIN_FECHA = ["PENDIENTE_COORDINACION", "PENDIENTE_CARTA"];

const SQL_IMPACTO = `
  (SELECT COUNT(*) FROM Medicos m WHERE m.id_especialidad = e.id AND m.activo = TRUE)::int AS medicos_activos,
  (SELECT COUNT(*) FROM Citas c
   WHERE c.id_especialidad = e.id AND c.eliminado = FALSE
     AND c.estado_cita = ANY($1::text[])
     AND c.fecha_cita >= (NOW() AT TIME ZONE 'America/Lima')::date)::int AS citas_programadas,
  (SELECT TO_CHAR(MAX(c.fecha_cita), 'YYYY-MM-DD') FROM Citas c
   WHERE c.id_especialidad = e.id AND c.eliminado = FALSE
     AND c.estado_cita = ANY($1::text[])
     AND c.fecha_cita >= (NOW() AT TIME ZONE 'America/Lima')::date) AS ultima_cita,
  (SELECT COUNT(*) FROM Citas c
   WHERE c.id_especialidad = e.id AND c.eliminado = FALSE
     AND c.estado_cita = ANY($2::text[]))::int AS solicitudes_sin_fecha`;

const specialtiesRepository = {
  async listarGestion({ estado, busqueda }, db = pool) {
    const condiciones = [];
    const params = [ESTADOS_PROGRAMADAS, ESTADOS_SIN_FECHA];

    if (estado === "activas") condiciones.push("e.activo = TRUE");
    else if (estado === "inactivas") condiciones.push("e.activo = FALSE");

    if (busqueda) {
      params.push(`%${busqueda}%`);
      condiciones.push(`e.nombre_especialidad ILIKE $${params.length}`);
    }

    const r = await db.query(
      `SELECT e.id, e.nombre_especialidad, e.tarifa_base, e.activo, e.fecha_baja,
              TO_CHAR(e.fecha_fin_atencion, 'YYYY-MM-DD') AS fecha_fin_atencion,
              ${SQL_IMPACTO}
       FROM Especialidades e
       ${condiciones.length ? `WHERE ${condiciones.join(" AND ")}` : ""}
       ORDER BY e.nombre_especialidad ASC`,
      params,
    );
    return r.rows;
  },

  async obtenerImpacto(id, db = pool) {
    const r = await db.query(
      `SELECT e.id, e.nombre_especialidad, e.activo, ${SQL_IMPACTO}
       FROM Especialidades e WHERE e.id = $3`,
      [ESTADOS_PROGRAMADAS, ESTADOS_SIN_FECHA, id],
    );
    return r.rows[0] || null;
  },

  async bloquearConImpacto(id, db = pool) {
    const r = await db.query(
      `SELECT e.id, e.nombre_especialidad, e.activo, ${SQL_IMPACTO}
       FROM Especialidades e WHERE e.id = $3
       FOR UPDATE OF e`,
      [ESTADOS_PROGRAMADAS, ESTADOS_SIN_FECHA, id],
    );
    return r.rows[0] || null;
  },

  async listarNombres(db = pool) {
    const r = await db.query("SELECT id, nombre_especialidad FROM Especialidades");
    return r.rows;
  },

  async listarNombresActivos(db = pool) {
    const r = await db.query(
      "SELECT nombre_especialidad FROM Especialidades WHERE activo = TRUE ORDER BY nombre_especialidad ASC",
    );
    return r.rows.map((x) => x.nombre_especialidad);
  },

  async listarCatalogo({ incluirInactivas }, db = pool) {
    const r = await db.query(
      `SELECT id, nombre_especialidad, tarifa_base, activo FROM Especialidades
       ${incluirInactivas ? "" : "WHERE activo = TRUE"}
       ORDER BY nombre_especialidad ASC`,
    );
    return r.rows;
  },

  async crear({ nombre_especialidad, tarifa_base }, db = pool) {
    const r = await db.query(
      `INSERT INTO Especialidades (nombre_especialidad, tarifa_base, activo)
       VALUES ($1, $2, TRUE)
       RETURNING id, nombre_especialidad, tarifa_base, activo`,
      [nombre_especialidad, tarifa_base],
    );
    return r.rows[0];
  },

  async bloquearParaEditar(id, db = pool) {
    const r = await db.query(
      "SELECT id, nombre_especialidad, tarifa_base FROM Especialidades WHERE id = $1 FOR UPDATE",
      [id],
    );
    return r.rows[0] || null;
  },

  async actualizar(id, { nombre_especialidad, tarifa_base }, db = pool) {
    await db.query(
      "UPDATE Especialidades SET nombre_especialidad = $1, tarifa_base = $2 WHERE id = $3",
      [nombre_especialidad, tarifa_base, id],
    );
  },

  async inhabilitar(id, fechaFinAtencion, db = pool) {
    await db.query(
      `UPDATE Especialidades
       SET activo = FALSE, fecha_baja = CURRENT_TIMESTAMP, fecha_fin_atencion = $1
       WHERE id = $2`,
      [fechaFinAtencion, id],
    );
  },

  async bloquearEstado(id, db = pool) {
    const r = await db.query(
      "SELECT id, nombre_especialidad, activo FROM Especialidades WHERE id = $1 FOR UPDATE",
      [id],
    );
    return r.rows[0] || null;
  },

  async rehabilitar(id, db = pool) {
    await db.query(
      `UPDATE Especialidades
       SET activo = TRUE, fecha_baja = NULL, fecha_fin_atencion = NULL
       WHERE id = $1`,
      [id],
    );
  },

  async obtenerNombreYEstado(id, db = pool) {
    const r = await db.query("SELECT nombre_especialidad, activo FROM Especialidades WHERE id = $1", [id]);
    return r.rows[0] || null;
  },

  async obtenerEstado(id, db = pool) {
    const r = await db.query("SELECT id, activo FROM Especialidades WHERE id = $1", [id]);
    return r.rows[0] || null;
  },

  async buscarPorNombre(nombre, db = pool) {
    const r = await db.query(
      "SELECT id, tarifa_base, activo FROM Especialidades WHERE nombre_especialidad = $1",
      [nombre],
    );
    return r.rows[0] || null;
  },

  async obtenerCierre(id, db = pool) {
    const r = await db.query(
      `SELECT nombre_especialidad, activo,
              TO_CHAR(fecha_fin_atencion, 'YYYY-MM-DD') AS fecha_fin_atencion
       FROM Especialidades WHERE id = $1`,
      [id],
    );
    return r.rows[0] || null;
  },
};

module.exports = specialtiesRepository;
