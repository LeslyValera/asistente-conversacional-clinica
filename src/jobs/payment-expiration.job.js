const citaService = require("../services/appointment.service");

const INTERVALO_MS = 10 * 60 * 1000;

function iniciarCronExpiracionPagos() {
  console.log("[Cron] Iniciando revisión periódica de pagos vencidos-cada 10 min...");

  setInterval(async () => {
    const resultado = await citaService.expirarPagosVencidos();
    if (resultado.procesadas > 0) {
      console.log(`[Cron] ${resultado.procesadas} cita(s) marcadas como PAGO_EXPIRADO.`);
    }
  }, INTERVALO_MS);

  citaService.expirarPagosVencidos();
}

module.exports = { iniciarCronExpiracionPagos };