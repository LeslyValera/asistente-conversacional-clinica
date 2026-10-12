const pool = require("../config/database");

async function abrir() {
  const db = await pool.connect();
  return {
    db,
    iniciar: () => db.query("BEGIN"),
    confirmar: () => db.query("COMMIT"),
    revertir: () => db.query("ROLLBACK"),
    liberar: () => db.release(),
  };
}

module.exports = { abrir };
