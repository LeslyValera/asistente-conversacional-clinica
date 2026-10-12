const aiService = require("../services/ai.service");
const whatsappService = require("../services/whatsapp.service");
const citaService = require("../services/appointment.service");
const fechas = require("../utils/dates");
const citasRepository = require("../repositories/appointments.repository");
const { pareceUnaPregunta } = require("./text-analysis");
const { responder } = require("./reply");

async function citaDeFamilia(dnis, estados) {
  return citasRepository.buscarUltimaDeFamilia(dnis, estados);
}

async function enviarLinkDePago(telefono, resultado, s, resp) {
  if (!resultado.linkPago) {
    resp.message("Tuvimos un problema generando tu link de pago. Por favor llama al (044) 284331.");
    return;
  }
  const cita = resultado.cita;
  await whatsappService.enviarLinkPago(telefono, {
    nombres: cita.nombres || "Paciente",
    especialidad: cita.nombre_especialidad,
    fecha: cita.fecha_cita ? fechas.formatFechaLarga(cita.fecha_cita) : "por confirmar",
    hora: cita.hora_inicio_cita ? fechas.formatHora12(cita.hora_inicio_cita) : "por confirmar",
    monto: parseFloat(cita.tarifa_aplicada || 150).toFixed(2),
    linkProxy: resultado.linkPago,
    idSesion: s.idSesion,
  });
}

async function atenderPagosDeFamilia({ s, texto, telefono, resp }, pacientesVinculados) {
  const dnisFamilia = pacientesVinculados.map((v) => v.dni_paciente);
  const citaEsperandoPago = await citaDeFamilia(dnisFamilia, ["PENDIENTE_ELECCION_PAGO"]);

  if (citaEsperandoPago) {
    const opcion = texto.trim();
    if (opcion === "1" || opcion === "2") {
      const canalElegido = opcion === "1" ? "digital" : "presencial";
      const resultado = await citaService.procesarEleccionCanalPago(
        citaEsperandoPago.dni_paciente,
        canalElegido,
      );

      if (!resultado.success) {
        resp.message(resultado.error);
      } else if (canalElegido === "digital") {
        await enviarLinkDePago(telefono, resultado, s, resp);
      } else {
        resp.message(
          `✅ Perfecto, pagarás en *Caja* el día de tu cita. ` +
            `Llega 15 minutos antes con tu DNI. ¡Te esperamos! 🏥`,
        );
      }
      return responder();
    } else if (pareceUnaPregunta(texto)) {
      const iaResp = await aiService.procesarMensaje(texto);
      resp.message(
        `${iaResp}\n\n---\n` +
          `Tienes una cita coordinada esperando tu elección de pago. ` +
          `Responde:\n1️⃣ Pago digital (24h para pagar)\n2️⃣ Pago presencial (en Caja)`,
      );
      return responder();
    } else {
      resp.message(
        `Tienes una cita coordinada esperando tu elección de pago. ` +
          `Por favor responde:\n\n1️⃣ Pago digital (24h para pagar)\n2️⃣ Pago presencial (en Caja)`,
      );
      return responder();
    }
  }

  const citaPendientePago = await citaDeFamilia(dnisFamilia, [
    "PENDIENTE_PAGO",
    "PAGO_EXPIRADO",
    "PENDIENTE_REASIGNACION",
  ]);

  if (texto.trim().toLowerCase() === "regenerar") {
    const resultado = await citaService.regenerarLinkPago(
      citaPendientePago?.dni_paciente || dnisFamilia[0],
    );

    if (!resultado.success) {
      resp.message(
        resultado.cupoOcupado
          ? `😔 ${resultado.error}\n\nEscríbenos "agendar una cita" para coordinar un nuevo horario.`
          : resultado.error,
      );
    } else {
      await enviarLinkDePago(telefono, resultado, s, resp);
    }
    return responder();
  }

  if (citaPendientePago && citaPendientePago.estado_cita !== "PENDIENTE_REASIGNACION") {
    const { estado_cita, id } = citaPendientePago;

    if (estado_cita === "PAGO_EXPIRADO") {
      resp.message(
        `⚠️ Tu link de pago anterior venció (Ref. #${id}).\n\n` +
          `Escribe *"regenerar"* para obtener un nuevo enlace de pago, ` +
          `si tu horario aún está disponible.`,
      );
    } else {
      resp.message(
        `ℹ️ Tienes una cita pendiente de pago (Ref. #${id}).\n\n` +
          `Si el link que te enviamos no funciona o ya venció, ` +
          `escribe *"regenerar"* para obtener uno nuevo.\n\n` +
          `Si prefieres pagar en persona, llámanos al *(044) 284331* ` +
          `para cambiar tu método de pago.`,
      );
    }
    return responder();
  }
}

module.exports = { atenderPagosDeFamilia };
