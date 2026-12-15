const aiService = require("../../services/ai.service");
const coberturaService = require("../../services/coverage.service");
const { getMensajeBienvenida, MENSAJES_COBERTURA, especialidadesActivas } = require("../messages");
const { detectarIntencion, esPreguntaExplicita, quiereReiniciar, normalizarTexto } = require("../text-analysis");
const { buscarEspecialidad } = require("../specialty-matcher");
const { sesiones } = require("../sessions");
const { responder } = require("../reply");

const PREGUNTA_POR_DISPONIBILIDAD = /\b(tienen|tiene|hay|atienden|atiende|cuentan|cuenta|ofrecen|ofrece)\b/;
const PREGUNTA_DE_OTRO_TIPO = /\b(cuanto|cuesta|precio|precios|costo|costos|tarifa|horario|horarios|donde|cuando|como|requisitos|ubicacion|direccion)\b/;
const MAXIMO_PALABRAS_SIN_PREGUNTA = 3;
const ES_SI = /^(1|s[ií]\b|si,|claro|ok|dale|bueno)/i;
const ES_NO = /^(2|no\b|no,|prefiero|llam)/i;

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

function consultaDeEspecialidad(texto) {
  const sinTildes = normalizarTexto(texto.trim());
  if (PREGUNTA_DE_OTRO_TIPO.test(sinTildes)) return null;
  const palabras = sinTildes.replace(/[^a-z0-9ñ ]/g, " ").split(/\s+/).filter(Boolean);
  if (!PREGUNTA_POR_DISPONIBILIDAD.test(sinTildes) && palabras.length > MAXIMO_PALABRAS_SIN_PREGUNTA) return null;
  const resultado = buscarEspecialidad(texto, especialidadesActivas());
  return resultado.tipo === "no_reconocida" ? null : resultado;
}

function limpiarConsulta(s) {
  delete s._especialidadConsultada;
  delete s._opcionesConsulta;
}

async function ofrecerEspecialidad(s, esp, resp) {
  const { idEspecialidad, medicos } = await coberturaService.medicosDe(esp);
  limpiarConsulta(s);
  s._saludoEnviado = true;
  if (medicos.length === 0) {
    s._pedido = { idEspecialidad, especialidadSolicitada: null, nombre: esp };
    s.paso = "confirmar_pedido_especialidad";
    resp.message(MENSAJES_COBERTURA.sinMedicos(esp));
    return;
  }
  s._especialidadConsultada = esp;
  s.paso = "confirmar_agendar_especialidad";
  resp.message(
    `Sí, en la clínica tenemos *${esp}*. ¿Quieres agendar una cita?\n\n` +
      `1️⃣ Sí, agendar\n2️⃣ No, gracias`,
  );
}

async function responderConsultaEspecialidad(s, consulta, resp) {
  if (consulta.tipo === "encontrada") return ofrecerEspecialidad(s, consulta.especialidad, resp);
  s._saludoEnviado = true;
  if (consulta.tipo === "sugerencias") {
    s._opcionesConsulta = consulta.opciones;
    s.paso = "elegir_especialidad_consulta";
    resp.message(
      `¿A cuál de estas te refieres?\n\n` +
        consulta.opciones.map((e, i) => `${i + 1}️⃣ ${e}`).join("\n"),
    );
    return;
  }
  s._pedido = { idEspecialidad: null, especialidadSolicitada: consulta.nombreSolicitado, nombre: consulta.nombreSolicitado };
  s.paso = "confirmar_pedido_especialidad";
  resp.message(MENSAJES_COBERTURA.noOfrecida(consulta.nombreSolicitado));
}

async function esperandoIntencion({ s, texto, resp }) {
  const intencion = detectarIntencion(texto);

  if (intencion) {
    s._saludoEnviado = true;
    s.tipoPaciente = intencion;
    s.paso = "inicio";
    return iniciarFlujoAgendamiento(s, resp);
  }

  const consulta = consultaDeEspecialidad(texto);
  if (consulta) {
    await responderConsultaEspecialidad(s, consulta, resp);
    return responder(s.idSesion);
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

function volverAlInicio(ctx) {
  const { s } = ctx;
  limpiarConsulta(s);
  delete s._pedido;
  s.paso = "esperando_intencion";
  return esperandoIntencion(ctx);
}

async function confirmarAgendarEspecialidad(ctx) {
  const { s, texto, resp } = ctx;
  const r = texto.trim();
  if (ES_SI.test(r)) {
    s.tipoPaciente = "Particular";
    s._especialidadElegida = s._especialidadConsultada;
    limpiarConsulta(s);
    return iniciarFlujoAgendamiento(s, resp);
  }
  if (ES_NO.test(r)) {
    limpiarConsulta(s);
    s.paso = "esperando_intencion";
    resp.message("Entendido. Si necesitas algo más, escríbeme. 🙂");
    return responder(s.idSesion);
  }
  return volverAlInicio(ctx);
}

async function confirmarPedidoEspecialidad(ctx) {
  const { s, texto, telefonoWA, resp } = ctx;
  const r = texto.trim();
  if (ES_SI.test(r)) {
    s.tipoPaciente = "Particular";
    s.paso = "esperando_dni";
    resp.message(
      `Para registrar tu pedido de *${s._pedido.nombre}*, indícame el *DNI* de la persona ` +
        `que se atenderá (puede ser el tuyo o el de un familiar).`,
    );
    return responder(s.idSesion);
  }
  if (ES_NO.test(r)) {
    resp.message(MENSAJES_COBERTURA.preferirLlamar());
    sesiones.delete(telefonoWA);
    return responder(s.idSesion);
  }
  return volverAlInicio(ctx);
}

async function elegirEspecialidadConsulta(ctx) {
  const { s, texto, resp } = ctx;
  const opciones = s._opcionesConsulta || [];
  const num = Number(texto.trim());
  if (Number.isInteger(num) && num >= 1 && num <= opciones.length) {
    await ofrecerEspecialidad(s, opciones[num - 1], resp);
    return responder(s.idSesion);
  }
  return volverAlInicio(ctx);
}

async function inicio({ s, resp }) {
  return iniciarFlujoAgendamiento(s, resp);
}

const pasos = {
  esperando_intencion: esperandoIntencion,
  inicio: inicio,
  confirmar_agendar_especialidad: confirmarAgendarEspecialidad,
  confirmar_pedido_especialidad: confirmarPedidoEspecialidad,
  elegir_especialidad_consulta: elegirEspecialidadConsulta,
};

module.exports = { pasos, iniciarFlujoAgendamiento, consultaDeEspecialidad };
