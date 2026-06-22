const { Pool } = require("pg");
const pgvector = require("pgvector/pg");
require("dotenv").config();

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

pool.on("error", (err) => {
  console.error("Error inesperado en el pool de PostgreSQL:", err.message);
});

module.exports = pool;
