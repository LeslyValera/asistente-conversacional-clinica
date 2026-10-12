const aiService = require("../../services/ai.service");
const { getMensajeBienvenida } = require("../messages");
const { detectarIntencion, esPreguntaExplicita, quiereReiniciar } = require("../text-analysis");
const { responder } = require("../reply");

function iniciarFlujoAgendamiento(s, resp) {
  const accion =
    s.tipoPaciente === "Seguro SOAT"
      ? "reprogramar tu cita de control"
      : "agendar tu cita";

  s.paso = "esperando_dni";
  resp.message(
    `¡Perfecto! Para ${accion}, indícame el *DNI* de la persona ` +
      `que se atenderá (puede ser el tuyo o el de un familiar).`,
  );

  return responder(s.idSesion);
}

async function esperandoIntencion({ s, texto, resp }) {
  const intencion = detectarIntencion(texto);

  if (intencion) {
    s._saludoEnviado = true;
    s.tipoPaciente = intencion;
    s.paso = "inicio";
    return iniciarFlujoAgendamiento(s, resp);
  }

  if (esPreguntaExplicita(texto)) {
    s._saludoEnviado = true;
    const iaResp = await aiService.procesarMensaje(texto);
    resp.message(
      `${iaResp}\n\n---\n` +
        `Responde *1* para agendar una cita particular o *2* para reprogramar un control SOAT.`,
    );
  } else if (!s._saludoEnviado || quiereReiniciar(texto)) {
    s._saludoEnviado = true;
    resp.message(getMensajeBienvenida());
  } else {
    const iaResp = await aiService.procesarMensaje(texto);
    resp.message(
      `${iaResp}\n\n---\n` +
        `Responde *1* para agendar una cita particular o *2* para reprogramar un control SOAT.`,
    );
  }
}

async function inicio({ s, resp }) {
  return iniciarFlujoAgendamiento(s, resp);
}

const pasos = {
  esperando_intencion: esperandoIntencion,
  inicio: inicio,
};

module.exports = { pasos, iniciarFlujoAgendamiento };
