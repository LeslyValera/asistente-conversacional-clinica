const pool = require("../config/database");

const FECHA_LIMA = (columna, formato) =>
  `TO_CHAR((${columna} AT TIME ZONE current_setting('TimeZone')) AT TIME ZONE 'America/Lima', '${formato}')`;

const privacyPoliciesRepository = {
  async obtenerBorrador(db = pool) {
    const r = await db.query(
      `SELECT id, resumen_chat, contenido, fecha_actualizacion
       FROM Politicas_Privacidad WHERE estado = 'BORRADOR'`,
    );
    return r.rows[0] || null;
  },

  async listarVersionesConDecisiones(db = pool) {
    const r = await db.query(
      `SELECT p.version, p.publicado_por_nombre,
              ${FECHA_LIMA("p.fecha_publicacion", "YYYY-MM-DD HH24:MI")} AS fecha_publicacion,
              COUNT(DISTINCT c.telefono) FILTER (WHERE c.decision = 'ACEPTO')::int  AS aceptaron,
              COUNT(DISTINCT c.telefono) FILTER (WHERE c.decision = 'RECHAZO')::int AS rechazaron,
              COUNT(DISTINCT c.telefono) FILTER (WHERE c.decision = 'REVOCO')::int  AS revocaron
       FROM Politicas_Privacidad p
       LEFT JOIN Consentimientos c ON c.version = p.version
       WHERE p.estado = 'PUBLICADA'
       GROUP BY p.version, p.publicado_por_nombre, p.fecha_publicacion
       ORDER BY p.version DESC`,
    );
    return r.rows;
  },

  async actualizarBorrador(id, { resumen_chat, contenido }, db = pool) {
    const r = await db.query(
      `UPDATE Politicas_Privacidad
       SET resumen_chat = $1, contenido = $2, fecha_actualizacion = CURRENT_TIMESTAMP
       WHERE id = $3
       RETURNING id, resumen_chat, contenido, fecha_actualizacion`,
      [resumen_chat, contenido, id],
    );
    return r.rows[0];
  },

  async crearBorrador({ resumen_chat, contenido }, db = pool) {
    const r = await db.query(
      `INSERT INTO Politicas_Privacidad (estado, resumen_chat, contenido)
       VALUES ('BORRADOR', $1, $2)
       RETURNING id, resumen_chat, contenido, fecha_actualizacion`,
      [resumen_chat, contenido],
    );
    return r.rows[0];
  },

  async bloquearParaPublicar(db) {
    await db.query("LOCK TABLE Politicas_Privacidad IN SHARE ROW EXCLUSIVE MODE");
  },

  async obtenerUltimaPublicada(db = pool) {
    const r = await db.query(
      `SELECT version, resumen_chat, contenido FROM Politicas_Privacidad
       WHERE estado = 'PUBLICADA' ORDER BY version DESC LIMIT 1`,
    );
    return r.rows[0] || null;
  },

  async publicar({ version, resumen, contenido, cuerpo, contentSid, publicadoPor, publicadoPorNombre }, db = pool) {
    const r = await db.query(
      `INSERT INTO Politicas_Privacidad
         (version, estado, resumen_chat, contenido, cuerpo_whatsapp, content_sid,
          publicado_por, publicado_por_nombre, fecha_publicacion)
       VALUES ($1, 'PUBLICADA', $2, $3, $4, $5, $6, $7, CURRENT_TIMESTAMP)
       RETURNING version, fecha_publicacion`,
      [version, resumen, contenido, cuerpo, contentSid, publicadoPor, publicadoPorNombre],
    );
    return r.rows[0];
  },

  async obtenerVersionPublicada(version, db = pool) {
    const r = await db.query(
      `SELECT p.version, p.resumen_chat, p.contenido, p.cuerpo_whatsapp, p.publicado_por_nombre,
              ${FECHA_LIMA("p.fecha_publicacion", "YYYY-MM-DD HH24:MI")} AS fecha_publicacion
       FROM Politicas_Privacidad p WHERE p.estado = 'PUBLICADA' AND p.version = $1`,
      [version],
    );
    return r.rows[0] || null;
  },

  async obtenerVigenteParaChat(db = pool) {
    const r = await db.query(
      `SELECT version, resumen_chat, cuerpo_whatsapp, content_sid
       FROM Politicas_Privacidad
       WHERE estado = 'PUBLICADA'
       ORDER BY version DESC
       LIMIT 1`,
    );
    return r.rows[0] || null;
  },

  async numeroVigente(db = pool) {
    const r = await db.query(`SELECT MAX(version) AS version FROM Politicas_Privacidad WHERE estado = 'PUBLICADA'`);
    return r.rows[0].version;
  },

  async obtenerTextoPublicado(version, db = pool) {
    const r = await db.query(
      `SELECT version, contenido,
              ${FECHA_LIMA("fecha_publicacion", "YYYY-MM-DD")} AS fecha_publicacion
       FROM Politicas_Privacidad
       WHERE estado = 'PUBLICADA' AND version = $1`,
      [version],
    );
    return r.rows[0] || null;
  },
};

module.exports = privacyPoliciesRepository;
