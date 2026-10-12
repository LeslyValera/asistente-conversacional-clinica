const { MercadoPagoConfig, Payment } = require("mercadopago");
const transaccion = require("../repositories/transaction");
const citasRepository = require("../repositories/appointments.repository");
const auditLogsRepository = require("../repositories/audit-logs.repository");
const whatsappService = require("../services/whatsapp.service");
const pacienteIdentidadService = require("../services/patient-identity.service");
const consentimientoService = require("../services/consent.service");
const incidenciasService = require("../services/incidents.service");
const fechas = require("../utils/dates");

async function incidenciaDePago(paymentId, dni, mensaje) {
  const codigo = `PAGO-${paymentId}`.slice(0, 40);
  if (await incidenciasService.existeConCodigo("MERCADO_PAGO", codigo)) return;
  await incidenciasService.registrar({
    tipo: "MERCADO_PAGO",
    pasoSesion: "webhook_pago",
    dni,
    mensaje,
    codigo,
  });
}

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

      if (await auditLogsRepository.existePagoDigitalProcesado(paymentId)) {
        console.log(
          `[Webhook MP] Pago ${paymentId} ya fue procesado anteriormente — ignorado.`,
        );
        return;
      }

      const cita = await citasRepository.buscarPendienteDePagoDigital(dniPaciente);

      if (!cita) {
        console.warn(
          `[Webhook MP] No se encontró cita pendiente de pago para DNI ${dniPaciente}.`,
        );
        await incidenciaDePago(
          paymentId,
          dniPaciente,
          `Mercado Pago aprobó el pago ${paymentId} por S/ ${Number(pago.transaction_amount || 0).toFixed(2)}, pero no hay una cita pendiente de pago para ese paciente. Revisar y devolver o aplicar manualmente.`,
        );
        return;
      }

      const enReasignacion = cita.estado_cita === "PENDIENTE_REASIGNACION";

      const tarifaEsperada = parseFloat(cita.tarifa_aplicada || 0);
      const montoPagado = parseFloat(pago.transaction_amount || 0);

      if (Math.abs(montoPagado - tarifaEsperada) > 0.5) {
        console.error(
          `[Webhook MP] ⚠️ MONTO NO COINCIDE - Cita #${cita.id}: ` +
            `esperado S/ ${tarifaEsperada.toFixed(2)}, recibido S/ ${montoPagado.toFixed(2)}. ` +
            `Pago ${paymentId} NO procesado por seguridad.`,
        );
        await incidenciaDePago(
          paymentId,
          dniPaciente,
          `El pago ${paymentId} de la cita #${cita.id} llegó por S/ ${montoPagado.toFixed(2)} y se esperaba S/ ${tarifaEsperada.toFixed(2)}. No se aplicó.`,
        );
        return;
      }

      const tx = await transaccion.abrir();
      try {
        await tx.iniciar();

        const nuevoEstado = enReasignacion
          ? "PENDIENTE_REASIGNACION"
          : "CITA_COORDINADA";

        if (enReasignacion) {
          await citasRepository.confirmarPagoDigitalEnReasignacion(cita.id, tx.db);
        } else {
          await citasRepository.confirmarPagoDigital(cita.id, nuevoEstado, tx.db);
        }

        await auditLogsRepository.registrar(
          {
            tipo: "PAGO_DIGITAL_CONFIRMADO",
            dni: dniPaciente,
            idCita: cita.id,
            mensaje: `Pago digital aprobado — Monto: S/ ${montoPagado.toFixed(2)}, PaymentID: ${paymentId}`,
            estadoAnterior: cita.estado_cita,
            estadoNuevo: nuevoEstado,
          },
          tx.db,
        );

        await tx.confirmar();

        console.log(
          `[Webhook MP] ✅ Cita #${cita.id} actualizada → ${nuevoEstado} ` +
            `(DNI: ${dniPaciente}, Pago: ${paymentId}, Monto: S/ ${montoPagado.toFixed(2)})`,
        );
      } catch (dbErr) {
        await tx.revertir();
        throw dbErr;
      } finally {
        tx.liberar();
      }

      const telefono =
        await pacienteIdentidadService.obtenerTelefonoMasReciente(dniPaciente);

      if (telefono && enReasignacion) {
        await whatsappService.enviar(
          telefono,
          `✅ *¡Pago confirmado!*\n\n` +
            `Tu pago de *S/ ${montoPagado.toFixed(2)}* ha sido procesado exitosamente (Ref. #${cita.id}).\n\n` +
            `Tu cita de *${cita.nombre_especialidad}* está siendo reprogramada. ` +
            `Nuestro personal te confirmará la nueva fecha por este medio.`,
        );
      } else if (telefono) {
        const fechaLeg = cita.fecha_cita
          ? fechas.formatFechaLarga(cita.fecha_cita, { conAnio: true })
          : "por confirmar";

        const horaLeg = cita.hora_inicio_cita
          ? fechas.formatHora12(cita.hora_inicio_cita)
          : "por confirmar";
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
          `[Webhook MP] 📱 Confirmación enviada por WhatsApp a ${consentimientoService.enmascararTelefono(telefono)}`,
        );
      } else {
        console.warn(
          `[Webhook MP] Sin teléfono registrado para DNI ${dniPaciente} - no se envió WhatsApp.`,
        );
      }
    } catch (error) {
      console.error("[Webhook MP] Error procesando evento:", error.message);
      await incidenciasService.registrar({
        tipo:
          incidenciasService.clasificar(error) === "BD" ? "BD" : "MERCADO_PAGO",
        pasoSesion: "webhook_pago",
        mensaje: error.message,
        codigo: error.status || error.code,
      });
    }
  },
};

module.exports = pagosController;
