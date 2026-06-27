const citasController = require("../controllers/citasController");

const INTERVALO_MS = 10 * 60 * 1000;

function iniciarCronExpiracionPagos() {
  console.log("[Cron] Iniciando revisión periódica de pagos vencidos-cada 10 min...");

  setInterval(async () => {
    const resultado = await citasController.expirarPagosVencidos();
    if (resultado.procesadas > 0) {
      console.log(`[Cron] ${resultado.procesadas} cita(s) marcadas como PAGO_EXPIRADO.`);
    }
  }, INTERVALO_MS);

  citasController.expirarPagosVencidos();
}

module.exports = { iniciarCronExpiracionPagos };