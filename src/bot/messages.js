const especialidadesService = require("../services/specialties.service");
const { ASEGURADORAS_SOAT } = require("./catalogs");

const especialidadesActivas = () => especialidadesService.nombresActivos();

const TELEFONO_CLINICA = "(044) 284331";
const MENSAJE_PREFIERE_LLAMAR =
  `Entendido. No registramos la cita ni guardamos los datos de esa persona. ` +
  `Puedes agendarla llamando al ${TELEFONO_CLINICA}.`;
const MENSAJE_LIMITE_INTENTOS_DNI =
  `No pudimos validar el DNI después de varios intentos, así que cerramos esta solicitud. 🙏\n\n` +
  `Puedes escribirnos de nuevo cuando tengas el número a la mano, o llamarnos al ${TELEFONO_CLINICA} ` +
  `para ayudarte a agendar tu cita.`;

const MENSAJES_CONSENTIMIENTO = {
  sinPolitica:
    `En este momento no podemos atenderte por este medio. ` +
    `Por favor llámanos al ${TELEFONO_CLINICA}.`,
  reofrecer:
    `Para continuar necesitamos que aceptes el aviso de privacidad. ` +
    `Si prefieres no hacerlo, puedes agendar tu cita llamando al ${TELEFONO_CLINICA}.`,
  rechazo:
    `Entendido. Sin tu aceptación no podemos continuar por este medio y no guardamos esta conversación. ` +
    `Puedes agendar tu cita llamando al ${TELEFONO_CLINICA}. Si cambias de opinión, escríbenos de nuevo.`,
  revocado:
    `Registramos tu solicitud. Ya no te escribiremos por este medio y eliminamos el contenido de tus conversaciones. ` +
    `Tus citas ya programadas se mantienen; para cancelarlas o pedir la eliminación completa de tus datos ` +
    `llama al ${TELEFONO_CLINICA}.`,
  yaRegistrado:
    "Tu aceptación ya está registrada. Puedes continuar con tu consulta. " +
    "Si deseas retirarla, escribe *revocar*.",
  avisoYaRespondido:
    "Ya registramos tu respuesta a ese aviso. Te enviamos el aviso nuevamente por si deseas continuar.",
  versionAnterior:
    "Ese botón corresponde a una versión anterior del aviso de privacidad.",
};

const MENSAJES_COBERTURA = {
  sinMedicos: (especialidad) =>
    `Por ahora no tenemos un médico disponible en *${especialidad}*. \n\n` +
    `Nuestra secretaría puede buscar un especialista y contactarte en cuanto ` +
    `lo consiga. ¿Quieres que registremos tu solicitud?\n\n` +
    `1️⃣ Sí, déjenme registrada\n2️⃣ Prefiero llamar`,

  noOfrecida: (especialidad) =>
    `Por ahora no tenemos *${especialidad}* en la clínica. \n\n` +
    `Nuestra secretaría puede buscar un especialista y contactarte cuando ` +
    `lo consiga. ¿Quieres que registremos tu pedido?\n\n` +
    `1️⃣ Sí, déjenme registrado\n2️⃣ Prefiero llamar\n\n` +
    `Si quisiste escribir otra especialidad, escríbela de nuevo.`,

  solicitudRegistrada: (especialidad) =>
    `✅ Registramos tu solicitud de *${especialidad}*.\n\n` +
    `Nuestra secretaría buscará un especialista y te escribirá o te llamará ` +
    `a este mismo número. Si prefieres adelantarte, llámanos al ${TELEFONO_CLINICA}.`,

  solicitudExistente: (especialidad) =>
    `Ya tenías una solicitud de *${especialidad}* registrada, así que no la ` +
    `dupliqué. 🙂\n\nNuestra secretaría te contactará a este número. ` +
    `Si necesitas apurarlo, llámanos al ${TELEFONO_CLINICA}.`,

  preferirLlamar: () =>
    `Sin problema. Puedes consultarnos por esa especialidad llamando al ` +
    `${TELEFONO_CLINICA}. ¡Gracias por escribirnos! 🏥`,
};

const PREGUNTA_TURNO = `¿En qué turno prefieres tu cita?\n\n1️⃣ Mañana\n2️⃣ Tarde\n3️⃣ Me da igual`;

const AVISO_OTRA_ESPECIALIDAD = `Si prefieres otra especialidad, escribe *otra*.`;

function getMensajeRecordatorioPaso(paso) {
  const recordatorios = {
    confirmar_medicos:
      "Cuando gustes, responde con el *número del médico* que prefieres, o escribe *otra* para elegir otra especialidad.",
    elegir_especialidad_sugerida:
      "Cuando gustes, responde con el *número* de la especialidad que buscas o escribe su nombre.",
    confirmar_solicitud:
      "Cuando gustes, responde *1* para que registremos tu solicitud o *2* si prefieres llamar.",
    esperando_dni:
      "Cuando gustes, indícame el *DNI* de la persona que se atenderá para continuar.",
    esperando_dni_apoderado:
      "Cuando gustes, indícame el *DNI del apoderado* para continuar.",
    esperando_compania_seguro: `Cuando gustes, continuemos:\n\n${getMensajeAseguradorasSOAT()}`,
    confirmar_aseguradora:
      "Cuando gustes, confirma si la aseguradora es correcta: *1* (sí) o *2* (no, cambiar).",
    esperando_placa_vehiculo:
      "Cuando gustes, indícame la *placa del vehículo* involucrado para continuar (formato: *ABC-123*).",
    confirmar_placa:
      "Cuando gustes, confirma si la placa es correcta: *1* (sí) o *2* (no, corregir).",
    esperando_fecha_orden:
      "Cuando gustes, indícame la *fecha escrita en tu orden médica* (DD/MM/AAAA) para continuar.",
    confirmar_fecha_orden:
      "Cuando gustes, confirma si la fecha es correcta: *1* (sí) o *2* (no, corregir).",
    confirmar_servicio_soat:
      "Cuando gustes, confirma si el servicio es correcto: *1* (sí) o *2* (no, cambiar).",
    confirmar_especialidad:
      "Cuando gustes, confirma si la especialidad es correcta: *1* (sí) o *2* (no, cambiar).",
    esperando_servicio_soat:
      "Cuando gustes, escríbeme la *especialidad o servicio* para tu control (ej: fisioterapia, traumatología).",
    esperando_especialidad: `Cuando gustes, continuemos:\n\n${getMensajeEspecialidades()}`,
    esperando_preferencia_horaria:
      "Cuando gustes, indícame el turno de tu cita: *1* mañana, *2* tarde o *3* me da igual.",
  };
  return recordatorios[paso] || null;
}

function getMensajeBienvenida() {
  return (
    `¡Hola! 👋 Soy el asistente virtual de la *Clínica Fátima*.\n\n` +
    `¿En qué puedo ayudarte?\n\n` +
    `1️⃣ Agendar una cita particular\n` +
    `2️⃣ Reprogramar cita de control (SOAT)\n\n` +
    `También puedo resolver dudas sobre horarios, precios, especialidades o ubicación. Solo pregúntame. 😊`
  );
}

function getMensajeAseguradorasSOAT() {
  return (
    `¿Con cuál aseguradora SOAT estás cubierto?\n\n` +
    ASEGURADORAS_SOAT.map((a, i) => `${i + 1}. ${a}`).join("\n") +
    `\n\nResponde con el número.`
  );
}

function getMensajeEspecialidades() {
  const lista = especialidadesActivas();
  if (lista.length === 0) {
    return (
      `En este momento no tenemos especialidades disponibles para agendar por este medio. ` +
      `Por favor llámanos al (044) 284331.`
    );
  }
  return (
    `¿Para qué especialidad es la consulta?\n\n` +
    lista.map((e, i) => `${i + 1}. ${e}`).join("\n") +
    `\n\nResponde con el *número* o escribe el *nombre*.`
  );
}

function getMensajeCitaActiva(estado, idCita) {
  const msgs = {
    PENDIENTE_COORDINACION: "Tu solicitud está siendo revisada por Secretaria.",
    PENDIENTE_CARTA: "Tu solicitud está siendo revisada por Secretaria (SOAT).",
    PENDIENTE_APROBACION_CARTA:
      "Tu cita ya tiene médico y fecha. Administración está aprobando tu Carta de Garantía (hasta 72 horas hábiles).",
    PENDIENTE_ELECCION_PAGO:
      "Tu cita ya está coordinada. Por favor responde 1 (digital) o 2 (presencial) para elegir tu método de pago.",
    PENDIENTE_PAGO:
      "Tu cita está coordinada y esperando tu pago. Revisa el link que te enviamos.",
    PAGO_EXPIRADO:
      'Tu enlace de pago anterior venció. Responde "regenerar" para intentar obtener uno nuevo, si tu horario sigue disponible.',
    CITA_COORDINADA:
      "Tu cita ya está confirmada. Si necesitas ayuda llámanos al (044) 284331.",
  };
  return (
    `ℹ️ Ya tienes una solicitud en proceso:\n${msgs[estado] || `Estado: ${estado}`}\n\n` +
    `Ref. #${idCita} — Clínica Fátima.`
  );
}

module.exports = {
  TELEFONO_CLINICA,
  MENSAJE_PREFIERE_LLAMAR,
  MENSAJE_LIMITE_INTENTOS_DNI,
  MENSAJES_COBERTURA,
  PREGUNTA_TURNO,
  AVISO_OTRA_ESPECIALIDAD,
  MENSAJES_CONSENTIMIENTO,
  getMensajeBienvenida,
  getMensajeAseguradorasSOAT,
  getMensajeEspecialidades,
  getMensajeCitaActiva,
  getMensajeRecordatorioPaso,
  especialidadesActivas,
};
