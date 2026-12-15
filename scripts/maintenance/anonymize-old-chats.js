require("dotenv").config();
const pool = require("../../src/config/database");

const DIAS = parseInt(process.env.CHAT_RETENCION_DIAS || "180", 10);
const CONFIRMAR = process.argv.includes("--confirmar");

(async () => {
  if (!Number.isInteger(DIAS) || DIAS < 1) {
    console.error("CHAT_RETENCION_DIAS debe ser un número entero de días mayor a 0.");
    process.exit(1);
  }

  const condicion = `mensaje IS NOT NULL AND fecha < LOCALTIMESTAMP - make_interval(days => $1)`;

  try {
    const conteo = await pool.query(`SELECT COUNT(*)::int AS total FROM Logs_WhatsApp WHERE ${condicion}`, [DIAS]);
    const total = conteo.rows[0].total;
    console.log(`Mensajes de chat con más de ${DIAS} días que aún conservan texto: ${total}`);

    if (!CONFIRMAR) {
      console.log("Modo consulta: no se modificó nada. Ejecuta con --confirmar para borrar el texto de esos mensajes.");
      return;
    }

    const r = await pool.query(`UPDATE Logs_WhatsApp SET mensaje = NULL WHERE ${condicion}`, [DIAS]);
    console.log(`Listo: se borró el texto de ${r.rowCount} mensajes. Fechas, dirección y métricas de sesión se conservan.`);
  } catch (err) {
    console.error("Error aplicando la retención:", err.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
})();
