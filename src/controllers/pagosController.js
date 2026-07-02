const pool = require("../config/database");
const { MercadoPagoConfig, Payment } = require("mercadopago");
const whatsappService = require("../services/whatsappService");
const pacienteIdentidadService = require("../services/pacienteIdentidadService");

const mpClient = new MercadoPagoConfig({
  accessToken: process.env.MP_ACCESS_TOKEN,
});

function extraerNotificacion(req) {
  if (req.body.type && req.body.data?.id) {
    return { tipo: req.body.type, paymentId: String(req.body.data.id) };
  }

  if (req.body.topic && req.body.id) {
    return { tipo: req.body.topic, paymentId: String(req.body.id) };
  }

  if (req.query.topic && req.query.id) {
    return { tipo: req.query.topic, paymentId: String(req.query.id) };
  }

  if (req.body.action && req.body.data?.id) {
    const actionType = req.body.action.split(".")[0];
    return { tipo: actionType, paymentId: String(req.body.data.id) };
  }

  return { tipo: null, paymentId: null };
}

const pagosController = {
  async recibirWebhook(req, res) {
    res.status(200).send("OK");

    try {
      console.log(`[Webhook MP] --- Notificación entrante ---`);
      console.log(`[Webhook MP] Query:`, JSON.stringify(req.query));
      console.log(`[Webhook MP] Body:`, JSON.stringify(req.body));

      const { tipo, paymentId } = extraerNotificacion(req);

      console.log(
        `[Webhook MP] Tipo extraído: "${tipo}", PaymentID: "${paymentId}"`,
      );

      if (tipo !== "payment") {
        console.log(
          `[Webhook MP] Tipo "${tipo}" ignorado (solo procesamos "payment").`,
        );
        return;
      }

      if (!paymentId) {
        console.warn("[Webhook MP] Sin paymentId — ignorado.");
        return;
      }

      const paymentApi = new Payment(mpClient);
      const pago = await paymentApi.get({ id: paymentId });

      console.log(
        `[Webhook MP] Estado del pago ${paymentId}: "${pago.status}"`,
      );
      console.log(
        `[Webhook MP] external_reference: "${pago.external_reference}"`,
      );
      console.log(
        `[Webhook MP] Monto: ${pago.transaction_amount} ${pago.currency_id}`,
      );

      if (pago.status !== "approved") {
        console.log(
          `[Webhook MP] Pago ${paymentId} no aprobado (${pago.status}) — sin cambios en BD.`,
        );
        return;
      }

      const externalRef = pago.external_reference || "";
      const dniMatch = externalRef.match(/^DNI-(\d{8})$/);

      if (!dniMatch) {
        console.warn(
          `[Webhook MP] external_reference inválido: "${externalRef}"`,
        );
        return;
      }

      const dniPaciente = dniMatch[1];
      console.log(`[Webhook MP] DNI extraído: ${dniPaciente}`);

      const yaRegistrado = await pool.query(
        `SELECT id FROM Logs_Auditoria
         WHERE tipo_evento = 'PAGO_DIGITAL_CONFIRMADO'
           AND mensaje_log LIKE $1
         LIMIT 1`,
        [`%PaymentID: ${paymentId}%`],
      );

      if (yaRegistrado.rows.length > 0) {
        console.log(
          `[Webhook MP] Pago ${paymentId} ya fue procesado anteriormente — ignorado.`,
        );
        return;
      }

      const citaResult = await pool.query(
        `SELECT c.id, c.estado_cita, c.tarifa_aplicada, c.fecha_cita,
                c.hora_inicio_cita, c.dni_paciente,
                COALESCE(e.nombre_especialidad, c.servicio_soat) AS nombre_especialidad,
                m.nombres AS medico_nombres, m.apellidos AS medico_apellidos
         FROM Citas c
         LEFT JOIN Especialidades e ON c.id_especialidad = e.id
         LEFT JOIN Medicos m ON c.id_medico = m.id
         WHERE c.dni_paciente = $1
           AND c.estado_cita IN ('PENDIENTE_PAGO', 'PENDIENTE_ELECCION_PAGO')
         ORDER BY c.id DESC
         LIMIT 1`,
        [dniPaciente],
      );

      if (citaResult.rows.length === 0) {
        console.warn(
          `[Webhook MP] No se encontró cita pendiente de pago para DNI ${dniPaciente}.`,
        );
        return;
      }

      const cita = citaResult.rows[0];

      const tarifaEsperada = parseFloat(cita.tarifa_aplicada || 0);
      const montoPagado = parseFloat(pago.transaction_amount || 0);

      if (Math.abs(montoPagado - tarifaEsperada) > 0.5) {
        console.error(
          `[Webhook MP] ⚠️ MONTO NO COINCIDE — Cita #${cita.id}: ` +
            `esperado S/ ${tarifaEsperada.toFixed(2)}, recibido S/ ${montoPagado.toFixed(2)}. ` +
            `Pago ${paymentId} NO procesado por seguridad.`,
        );
        return;
      }

      const client = await pool.connect();
      try {
        await client.query("BEGIN");

        const nuevoEstado = "CITA_COORDINADA";

        await client.query(
          `UPDATE Citas SET estado_cita = $1, pago_confirmado = true WHERE id = $2`,
          [nuevoEstado, cita.id],
        );

        await client.query(
          `INSERT INTO Logs_Auditoria
             (tipo_evento, dni_implicado, id_cita, mensaje_log, estado_anterior, estado_nuevo, estado_http)
           VALUES ($1, $2, $3, $4, $5, $6, 200)`,
          [
            "PAGO_DIGITAL_CONFIRMADO",
            dniPaciente,
            cita.id,
            `Pago digital aprobado — Monto: S/ ${montoPagado.toFixed(2)}, PaymentID: ${paymentId}`,
            cita.estado_cita,
            nuevoEstado,
          ],
        );

        await client.query("COMMIT");

        console.log(
          `[Webhook MP] ✅ Cita #${cita.id} actualizada → ${nuevoEstado} ` +
            `(DNI: ${dniPaciente}, Pago: ${paymentId}, Monto: S/ ${montoPagado.toFixed(2)})`,
        );
      } catch (dbErr) {
        await client.query("ROLLBACK");
        throw dbErr;
      } finally {
        client.release();
      }

      const telefono =
        await pacienteIdentidadService.obtenerTelefonoMasReciente(dniPaciente);

      if (telefono) {
        const fechaLeg = cita.fecha_cita
          ? new Date(cita.fecha_cita).toLocaleDateString("es-PE", {
              weekday: "long",
              day: "numeric",
              month: "long",
              year: "numeric",
            })
          : "por confirmar";

        const horaLeg = cita.hora_inicio_cita || "por confirmar";
        const medico = cita.medico_nombres
          ? `Dr(a). ${cita.medico_nombres} ${cita.medico_apellidos}`
          : "por asignar";

        await whatsappService.enviar(
          telefono,
          `✅ *¡Pago confirmado!*\n\n` +
            `Tu pago de *S/ ${montoPagado.toFixed(2)}* ha sido procesado exitosamente.\n\n` +
            `📋 *Detalles de tu cita:*\n` +
            `• Especialidad: *${cita.nombre_especialidad}*\n` +
            `• Médico: *${medico}*\n` +
            `• Fecha: *${fechaLeg}*\n` +
            `• Hora: *${horaLeg}*\n\n` +
            `📌 *Recuerda:*\n` +
            `• Llega *10 minutos antes* de tu cita\n` +
            `• Trae tu *DNI* y este comprobante\n` +
            `• Ref. #${cita.id}\n\n` +
            `¡Te esperamos en la Clínica Fátima! 🏥`,
        );

        console.log(
          `[Webhook MP] 📱 Confirmación enviada por WhatsApp a ${telefono}`,
        );
      } else {
        console.warn(
          `[Webhook MP] Sin teléfono registrado para DNI ${dniPaciente} — no se envió WhatsApp.`,
        );
      }
    } catch (error) {
      console.error("[Webhook MP] Error procesando evento:", error.message);
    }
  },
};

module.exports = pagosController;
