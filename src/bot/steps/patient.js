const pacienteIdentidadService = require("../../services/patient-identity.service");
const whatsappService = require("../../services/whatsapp.service");
const consentimientoService = require("../../services/consent.service");
const incidenciasService = require("../../services/incidents.service");
const avisoPacienteService = require("../../services/patient-notice.service");
const citasRepository = require("../../repositories/appointments.repository");
const {
  MENSAJE_PREFIERE_LLAMAR,
  MENSAJE_LIMITE_INTENTOS_DNI,
  getMensajeAseguradorasSOAT,
  getMensajeEspecialidades,
  getMensajeCitaActiva,
} = require("../messages");
const { soloPrimerNombre } = require("../text-analysis");
const { sesiones } = require("../sessions");
const { responder } = require("../reply");
const { continuarConEspecialidad, registrarPedido } = require("./specialty");

const MAX_INTENTOS_DNI = 3;

function rechazarDni(s, resp, telefonoWA, mensaje) {
  s.intentosDni = (s.intentosDni || 0) + 1;
  if (s.intentosDni >= MAX_INTENTOS_DNI) {
    sesiones.delete(telefonoWA);
    resp.message(MENSAJE_LIMITE_INTENTOS_DNI);
    return responder(s.idSesion);
  }
  const restantes = MAX_INTENTOS_DNI - s.intentosDni;
  resp.message(`${mensaje}\n\nTe ${restantes === 1 ? "queda 1 intento" : `quedan ${restantes} intentos`}.`);
  return responder(s.idSesion);
}

function avanzarDespuesDePaciente(s) {
  if (s.tipoPaciente === "Seguro SOAT") {
    s.paso = "esperando_compania_seguro";
    return getMensajeAseguradorasSOAT();
  }
  s.paso = "esperando_especialidad";
  return getMensajeEspecialidades();
}

async function continuarDespuesDePaciente(s, resp, telefonoWA, prefijo) {
  if (s.tipoPaciente !== "Seguro SOAT" && s._pedido) {
    return registrarPedido(s, resp, telefonoWA, prefijo);
  }
  if (s.tipoPaciente !== "Seguro SOAT" && s._especialidadElegida) {
    return continuarConEspecialidad(s, s._especialidadElegida, resp, prefijo);
  }
  resp.message(`${prefijo}\n\n${avanzarDespuesDePaciente(s)}`);
  return null;
}

async function identificarPaciente(s, dniLimpio, resp, telefonoWA, telefono) {
  const activa = await citasRepository.buscarActivaDePaciente(dniLimpio);
  if (activa) {
    resp.message(getMensajeCitaActiva(activa.estado_cita, activa.id));
    sesiones.delete(telefonoWA);
    return;
  }

  const identidad =
    await pacienteIdentidadService.validarYClasificarPaciente(dniLimpio);

  if (!identidad.existe) {
    if (identidad.fallaServicio) {
      await incidenciasService.registrar({
        tipo: "RENIEC",
        pasoSesion: s.paso,
        telefono,
        idSesion: s.idSesion,
        dni: dniLimpio,
        mensaje: identidad.error || "VerificaPE no respondió",
        codigo: identidad.codigo,
      });
      resp.message(incidenciasService.mensajeParaPaciente("RENIEC"));
      return;
    }
    return rechazarDni(
      s,
      resp,
      telefonoWA,
      "No encontramos ese DNI en el registro nacional. Revisa el número e inténtalo de nuevo.",
    );
  }

  s.intentosDni = 0;
  s.dniPaciente = dniLimpio;
  s.nombresPaciente =
    `${identidad.nombres} ${identidad.apellidos}`.trim();
  s.nombreChat = soloPrimerNombre(identidad.nombres);
  s._nombresReales = identidad.nombres;
  s._apellidosReales = identidad.apellidos;
  s.esMenorEdad = identidad.esMenorEdad;
  s._fechaNacimiento = identidad.fechaNacimiento;
  s.dniApoderado = identidad.dniApoderado || null;

  if (identidad.esMenorEdad && !identidad.dniApoderado) {
    s.paso = "esperando_dni_apoderado";
    resp.message(
      `He identificado que *${s.nombreChat}* es menor de edad. 👶\n\n` +
        `Por políticas de la clínica, necesitamos el *DNI del padre, madre o tutor* ` +
        `responsable para continuar.`,
    );
  } else {
    return continuarDespuesDePaciente(s, resp, telefonoWA, `Gracias. Identifiqué a *${s.nombreChat}*.`);
  }
  return null;
}

async function esperandoDni({ s, texto, telefono, telefonoWA, resp }) {
  const dniLimpio = texto.replace(/[^0-9]/g, "");

  if (!/^\d{8}$/.test(dniLimpio)) {
    return rechazarDni(
      s,
      resp,
      telefonoWA,
      "El DNI debe tener exactamente 8 dígitos numéricos. Por favor inténtalo de nuevo.",
    );
  }

  if (!(await avisoPacienteService.yaInformado(telefono, dniLimpio))) {
    s._avisoPaciente = { dni: dniLimpio, textoOriginal: texto };
    s.paso = "confirmar_aviso_paciente";
    await whatsappService.enviarAvisoPaciente(telefonoWA, s.idSesion);
    return responder(s.idSesion);
  }

  await identificarPaciente(s, dniLimpio, resp, telefonoWA, telefono);
}

async function confirmarAvisoPaciente({ s, texto, payloadBoton, telefono, telefonoWA, resp, req }) {
  const respuesta = avisoPacienteService.interpretarRespuesta(payloadBoton, texto);
  const pendiente = s._avisoPaciente;

  if (!pendiente) {
    s.paso = "esperando_dni";
    resp.message("Indícame nuevamente el *DNI* de la persona que se atenderá.");
  } else if (respuesta?.eleccion === "CONTINUAR") {
    const vigente = await consentimientoService.obtenerVigente();
    await avisoPacienteService.registrarContinuar({
      telefono,
      dni: pendiente.dni,
      version: vigente.version,
      payload: respuesta.payload,
      messageSid: req.body.MessageSid || null,
      idSesion: s.idSesion,
    });
    delete s._avisoPaciente;
    s.paso = "esperando_dni";
    await identificarPaciente(s, pendiente.dni, resp, telefonoWA, telefono);
  } else if (respuesta?.eleccion === "LLAMAR") {
    await avisoPacienteService.ocultarDniEnChat({
      idSesion: s.idSesion,
      dni: pendiente.dni,
      textoOriginal: pendiente.textoOriginal,
    });
    sesiones.delete(telefonoWA);
    resp.message(MENSAJE_PREFIERE_LLAMAR);
    return responder(s.idSesion);
  } else if (esOtroDni(texto, pendiente.dni)) {
    const dniNuevo = texto.replace(/[^0-9]/g, "");
    if (await avisoPacienteService.yaInformado(telefono, dniNuevo)) {
      delete s._avisoPaciente;
      s.paso = "esperando_dni";
      return identificarPaciente(s, dniNuevo, resp, telefonoWA, telefono);
    }
    s._avisoPaciente = { dni: dniNuevo, textoOriginal: texto };
    resp.message(
      `Anoté el nuevo DNI. Para continuar elige una opción: *1* Continuar o *2* Prefiero llamar.`,
    );
  } else {
    resp.message(
      `Para continuar elige una opción: *1* Continuar o *2* Prefiero llamar.`,
    );
  }
  return null;
}

function esOtroDni(texto, dniPendiente) {
  const digitos = String(texto || "").replace(/[^0-9]/g, "");
  return /^\d{8}$/.test(digitos) && digitos !== dniPendiente;
}

async function esperandoDniApoderado({ s, texto, telefono, telefonoWA, resp }) {
  const dniApoderadoLimpio = texto.replace(/[^0-9]/g, "");

  if (!/^\d{8}$/.test(dniApoderadoLimpio)) {
    return rechazarDni(s, resp, telefonoWA, "El DNI del apoderado debe tener 8 dígitos. Inténtalo de nuevo.");
  }

  const identidadApoderado =
    await pacienteIdentidadService.validarYClasificarPaciente(
      dniApoderadoLimpio,
    );

  if (!identidadApoderado.existe) {
    if (identidadApoderado.fallaServicio) {
      await incidenciasService.registrar({
        tipo: "RENIEC",
        pasoSesion: s.paso,
        telefono,
        idSesion: s.idSesion,
        dni: dniApoderadoLimpio,
        mensaje: identidadApoderado.error || "VerificaPE no respondió",
        codigo: identidadApoderado.codigo,
      });
      resp.message(incidenciasService.mensajeParaPaciente("RENIEC"));
      return responder();
    }
    return rechazarDni(
      s,
      resp,
      telefonoWA,
      "No pudimos verificar el DNI del apoderado. Por favor revisa el número.",
    );
  }

  if (identidadApoderado.esMenorEdad) {
    return rechazarDni(
      s,
      resp,
      telefonoWA,
      "El apoderado debe ser una persona mayor de edad. Por favor proporciona otro DNI.",
    );
  }

  s.dniApoderado = dniApoderadoLimpio;
  return continuarDespuesDePaciente(
    s,
    resp,
    telefonoWA,
    `Apoderado registrado: *${soloPrimerNombre(identidadApoderado.nombres)}*.`,
  );
}

const pasos = {
  esperando_dni: esperandoDni,
  confirmar_aviso_paciente: confirmarAvisoPaciente,
  esperando_dni_apoderado: esperandoDniApoderado,
};

module.exports = { pasos, identificarPaciente, avanzarDespuesDePaciente };
