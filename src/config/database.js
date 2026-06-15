const { Pool } = require("pg");
const pgvector = require("pgvector/pg");
require("dotenv").config();

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});

pool.connect((err, client, release) => {
  if (err) {
    return console.error(
      "Error crítico de adquisición de conexión en PostgreSQL Cloud:",
      err.stack,
    );
  }
  console.log(
    "Pool de persistencia relacional conectado con éxito a Render PostgreSQL.",
  );
  release();
});

pool.on("connect", async (client) => {
  try {
    await pgvector.registerTypes(client);
  } catch (err) {
    console.error("Error al registrar pgvector en el cliente:", err);
  }
});

module.exports = pool;