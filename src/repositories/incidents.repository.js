const pool = require("../config/database");

const incidentsRepository = {
  async registrar({ tipo, pasoSesion, telefono, idSesion, dni, mensaje, codigo }, db = pool) {
    await db.query(
      `INSERT INTO Incidencias
         (tipo, paso_sesion, telefono, id_sesion, dni_implicado, mensaje, codigo)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [tipo, pasoSesion, telefono, idSesion, dni, mensaje, codigo],
    );
  },

  async existeConCodigo(tipo, codigo, db = pool) {
    const r = await db.query("SELECT 1 FROM Incidencias WHERE tipo = $1 AND codigo = $2 LIMIT 1", [tipo, codigo]);
    return r.rows.length > 0;
  },
};

module.exports = incidentsRepository;
