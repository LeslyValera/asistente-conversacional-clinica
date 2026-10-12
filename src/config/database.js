const pg = require("pg");
const { Pool, types } = pg;
const pgvector = require("pgvector/pg");
require("dotenv").config();

const OID_DATE = 1082;
const OID_TIMESTAMP = 1114;

types.setTypeParser(OID_DATE, (valor) => valor);
types.setTypeParser(OID_TIMESTAMP, (valor) => new Date(`${valor.replace(" ", "T")}Z`));
pg.defaults.parseInputDatesAsUTC = true;

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});

(async () => {
  let client;
  try {
    client = await pool.connect();
    await pgvector.registerTypes(client);
    console.log("Pool de base de datos y pgvector conectados y listos.");
  } catch (err) {
    console.error("Error crítico inicializando la BD o pgvector:", err.message);
  } finally {
    if (client) client.release();
  }
})();

pool.on("connect", (client) => {
  client.query("SET TIME ZONE 'UTC'").catch((err) => {
    console.error("No se pudo fijar la zona horaria de la sesión:", err.message);
  });
});

pool.on("error", (err) => {
  console.error("Error inesperado en el pool de PostgreSQL:", err.message);
});

module.exports = pool;
