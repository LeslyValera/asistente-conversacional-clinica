const aiService = require("../services/ai.service");
const { getMensajeBienvenida, getMensajeRecordatorioPaso } = require("./messages");
const { detectarIntencion, pareceUnaPregunta, quiereReiniciar } = require("./text-analysis");
const { PASOS_CON_ESCAPE } = require("./catalogs");
const { reiniciarSesion } = require("./sessions");
const { responder } = require("./reply");
const { iniciarFlujoAgendamiento, consultaDeEspecialidad } = require("./steps/intent");

const PASOS_QUE_ENTIENDEN_ESPECIALIDADES = ["esperando_especialidad", "elegir_especialidad_sugerida", "confirmar_solicitud"];

async function confirmarCambioFlujo({ s, texto, telefono, telefonoWA, resp }) {
  const limpio = texto.trim().toLowerCase();
  if (limpio === "1") {
    const intencion = s._intencionPendiente;
    delete s._intencionPendiente;
    delete s._pasoAnterior;
    const ns = reiniciarSesion(telefonoWA, telefono);
    ns.tipoPaciente = intencion;
    ns.paso = "inicio";
    return iniciarFlujoAgendamiento(ns, resp);
  } else if (limpio === "2") {
    s.paso = s._pasoAnterior;
    delete s._intencionPendiente;
    delete s._pasoAnterior;
    const recordatorio = getMensajeRecordatorioPaso(s.paso);
    resp.message(recordatorio || "Continuemos donde nos quedamos.");
    return responder();
  } else if (limpio === "3") {
    reiniciarSesion(telefonoWA, telefono);
    resp.message(getMensajeBienvenida());
    return responder();
  } else {
    resp.message("Responde *1*, *2* o *3* por favor.");
    return responder();
  }
}

async function atajosDuranteElFlujo({ s, texto, telefono, telefonoWA, resp }) {
  if (!PASOS_CON_ESCAPE.includes(s.paso)) return null;
  const textoLimpio = texto.trim();
  const intencionNueva =
    textoLimpio !== "1" && textoLimpio !== "2"
      ? detectarIntencion(texto)
      : null;
  if (intencionNueva && intencionNueva !== s.tipoPaciente) {
    const nombreIntencion =
      intencionNueva === "Particular"
        ? "agendar una cita particular"
        : "reprogramar un control SOAT";
    s._intencionPendiente = intencionNueva;
    s._pasoAnterior = s.paso;
    s.paso = "confirmar_cambio_flujo";
    resp.message(
      `Parece que quieres *${nombreIntencion}*.\n\n` +
        `1️⃣ Sí, quiero ${nombreIntencion}\n` +
        `2️⃣ No, quiero continuar con lo que estaba haciendo\n` +
        `3️⃣ Volver al menú principal`,
    );
    return responder();
  }

  if (quiereReiniciar(texto)) {
    reiniciarSesion(telefonoWA, telefono);
    resp.message(getMensajeBienvenida());
    return responder();
  }

  if (PASOS_QUE_ENTIENDEN_ESPECIALIDADES.includes(s.paso) && consultaDeEspecialidad(texto)) {
    return null;
  }

  if (pareceUnaPregunta(texto)) {
    const iaResp = await aiService.procesarMensaje(texto);
    const recordatorio = getMensajeRecordatorioPaso(s.paso);
    resp.message(
      recordatorio ? `${iaResp}\n\n---\n${recordatorio}` : iaResp,
    );
    return responder();
  }
  return null;
}

module.exports = { confirmarCambioFlujo, atajosDuranteElFlujo };
