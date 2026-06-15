const pool = require("../config/database");
const { MercadoPagoConfig, Payment, MerchantOrder } = require("mercadopago");

const mpClient = new MercadoPagoConfig({
  accessToken: process.env.MP_ACCESS_TOKEN,
});

const pagosController = {

  async recibirWebhook(req, res) {
    res.status(200).send("OK");

    try {
      const { type, data } = req.body;

      console.log(`[Webhook MP] Evento recibido → tipo: "${type}", id: "${data?.id}"`);

      if (type !== "payment") {
        console.log(`[Webhook MP] Tipo "${type}" ignorado (solo procesamos "payment").`);
        return;
      }

      const paymentId = data?.id;
      if (!paymentId) {
        console.warn("[Webhook MP] Payload sin data.id — ignorado.");
        return;
      }

      const paymentApi = new Payment(mpClient);
      const pago = await paymentApi.get({ id: paymentId });

      console.log(`[Webhook MP] Estado del pago ${paymentId}: "${pago.status}"`);
      console.log(`[Webhook MP] external_reference: "${pago.external_reference}"`);

      if (pago.status !== "approved") {
        console.log(`[Webhook MP] Pago ${paymentId} no aprobado (${pago.status}) — sin cambios en BD.`);
        return;
      }

      const externalRef = pago.external_reference || "";
      const dniMatch = externalRef.match(/^DNI-(\d{8})$/);

      if (!dniMatch) {
        console.warn(`[Webhook MP] external_reference inválido: "${externalRef}"`);
        return;
      }

      const dniPaciente = dniMatch[1];
      console.log(`[Webhook MP] DNI extraído: ${dniPaciente}`);

      const citaResult = await pool.query(
        `SELECT id, estado_cita
         FROM Citas
         WHERE dni_paciente = $1
           AND estado_cita IN ('PENDIENTE_COORDINACION', 'PENDIENTE_CARTA')
         ORDER BY id DESC
         LIMIT 1`,
        [dniPaciente]
      );

      if (citaResult.rows.length === 0) {
        console.warn(`[Webhook MP] No se encontró cita pendiente para DNI ${dniPaciente}.`);
        return;
      }

      const cita = citaResult.rows[0];
      console.log(`[Webhook MP] Cita encontrada: #${cita.id} (estado: ${cita.estado_cita})`);


      const nuevoEstado = "CITA_COORDINADA";

      await pool.query(
        `UPDATE Citas
         SET estado_cita = $1
         WHERE id = $2`,
        [nuevoEstado, cita.id]
      );

      console.log(`[Webhook MP] Cita #${cita.id} actualizada → ${nuevoEstado} (DNI: ${dniPaciente}, Pago: ${paymentId})`);

    } catch (error) {
      console.error("[Webhook MP] Error procesando evento:", error.message);
    }
  },
};

module.exports = pagosController;