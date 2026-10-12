const twilio = require("twilio");
const whatsappLogsRepository = require("../repositories/whatsapp-logs.repository");
const consentimientoService = require("./consent.service");
const incidenciasService = require("./incidents.service");
const avisoPacienteService = require("./patient-notice.service");

function registrarFalloTwilio(telefono, contexto, err, idSesion = null) {
  return incidenciasService.registrar({
    tipo: "TWILIO",
    pasoSesion: contexto,
    telefono: sinPrefijo(telefono),
    idSesion,
    mensaje: err.message,
    codigo: err.code,
  });
}

const ACCOUNT_SID = process.env.TWILIO_ACCOUNT_SID;
const AUTH_TOKEN = process.env.TWILIO_AUTH_TOKEN;
const FROM = process.env.TWILIO_WHATSAPP_FROM || "whatsapp:+14155238886";

if (!ACCOUNT_SID || !ACCOUNT_SID.startsWith("AC")) {
  console.error(
    "[WhatsApp OUT] TWILIO_ACCOUNT_SID inválido o ausente. " +
      "Debe empezar con 'AC' y NO debe tener espacios ni comillas. " +
      `Valor actual: "${ACCOUNT_SID}"`,
  );
}

if (!AUTH_TOKEN || AUTH_TOKEN.length < 30) {
  console.error(
    "[WhatsApp OUT] TWILIO_AUTH_TOKEN inválido, vacío, o demasiado corto. " +
      "Verifica que lo copiaste completo desde la consola de Twilio sin espacios.",
  );
}

const twilioClient = twilio(ACCOUNT_SID, AUTH_TOKEN);

const modoPrueba = () => process.env.WHATSAPP_DRY_RUN === "1";
const sinPrefijo = (telefono) => String(telefono || "").replace("whatsapp:", "");
const bandejaPruebas = [];
let contadorPruebas = 0;

function simularEnvio(telefono, tipo, contenido) {
  contadorPruebas += 1;
  const sid = `SMPRUEBA${String(contadorPruebas).padStart(8, "0")}`;
  bandejaPruebas.push({ telefono: sinPrefijo(telefono), tipo, contenido, sid });
  console.log(`[WhatsApp OUT][PRUEBA] ${tipo} a ${consentimientoService.enmascararTelefono(telefono)} — no se envió a Twilio`);
  return sid;
}

async function envioBloqueado(telefono) {
  try {
    return await consentimientoService.bloqueaEnvios(sinPrefijo(telefono));
  } catch (err) {
    console.error("[WhatsApp OUT] No se pudo verificar el consentimiento:", err.message);
    return true;
  }
}

const NOMBRE_CONTENIDO_AVISO_PACIENTE = "aviso_paciente_v1";
let contenidoAvisoPaciente = null;

function obtenerContenidoAvisoPaciente() {
  if (process.env.TWILIO_CONTENT_SID_AVISO_PACIENTE) {
    return Promise.resolve(process.env.TWILIO_CONTENT_SID_AVISO_PACIENTE);
  }
  if (!contenidoAvisoPaciente) {
    contenidoAvisoPaciente = (async () => {
      const existentes = await twilioClient.content.v1.contents.list({ pageSize: 100 });
      const previo = existentes.find((c) => c.friendlyName === NOMBRE_CONTENIDO_AVISO_PACIENTE);
      if (previo) return previo.sid;
      const cuerpo = avisoPacienteService.construirCuerpo();
      const creado = await twilioClient.content.v1.contents.create({
        friendlyName: NOMBRE_CONTENIDO_AVISO_PACIENTE,
        language: "es",
        types: {
          "twilio/quick-reply": {
            body: cuerpo,
            actions: [
              { title: avisoPacienteService.TITULO_CONTINUAR, id: avisoPacienteService.PAYLOAD_CONTINUAR },
              { title: avisoPacienteService.TITULO_LLAMAR, id: avisoPacienteService.PAYLOAD_LLAMAR },
            ],
          },
          "twilio/text": { body: `${cuerpo}\n\nResponde 1 para Continuar o 2 para Prefiero llamar.` },
        },
      });
      return creado.sid;
    })().catch((err) => {
      contenidoAvisoPaciente = null;
      throw err;
    });
  }
  return contenidoAvisoPaciente;
}

const whatsappService = {
  bandejaPruebas,

  async crearContenidoConsentimiento(version, cuerpo) {
    if (modoPrueba()) return null;
    const contenido = await twilioClient.content.v1.contents.create({
      friendlyName: `aviso_privacidad_v${version}`,
      language: "es",
      types: {
        "twilio/quick-reply": {
          body: cuerpo,
          actions: [
            { title: "Continuar", id: consentimientoService.payloadDe("ACEPTO", version) },
            { title: "No acepto", id: consentimientoService.payloadDe("RECHAZO", version) },
          ],
        },
        "twilio/text": {
          body: `${cuerpo}\n\nResponde 1 para Continuar o 2 para No acepto.`,
        },
      },
    });
    return contenido.sid;
  },

  async enviarConsentimiento(telefono, politica) {
    const to = telefono.startsWith("whatsapp:") ? telefono : `whatsapp:${telefono}`;
    if (modoPrueba()) return simularEnvio(to, "CONSENTIMIENTO", politica.cuerpo_whatsapp);

    if (politica.content_sid) {
      try {
        const result = await twilioClient.messages.create({ from: FROM, to, contentSid: politica.content_sid });
        console.log(`[WhatsApp OUT] Aviso de privacidad v${politica.version} enviado a ${consentimientoService.enmascararTelefono(to)}`);
        return result.sid;
      } catch (err) {
        console.error("[WhatsApp OUT] Falló el aviso con botones; se envía como texto:", err.message);
        await registrarFalloTwilio(to, "aviso_privacidad_botones", err);
      }
    }
    return this.enviar(
      to,
      `${politica.cuerpo_whatsapp}\n\nResponde 1 para Continuar o 2 para No acepto.`,
      null,
      { forzar: true, registrar: false },
    );
  },

  async enviarAvisoPaciente(telefono, idSesion = null) {
    const to = telefono.startsWith("whatsapp:") ? telefono : `whatsapp:${telefono}`;
    const cuerpo = avisoPacienteService.construirCuerpo();
    const registrarSalida = () =>
      whatsappLogsRepository.registrarSalida({ telefono: sinPrefijo(to), mensaje: cuerpo, idSesion }).catch(() => {});

    if (modoPrueba()) {
      registrarSalida();
      return simularEnvio(to, "AVISO_PACIENTE", cuerpo);
    }

    try {
      const contentSid = await obtenerContenidoAvisoPaciente();
      const result = await twilioClient.messages.create({ from: FROM, to, contentSid });
      console.log(`[WhatsApp OUT] Aviso por paciente enviado a ${consentimientoService.enmascararTelefono(to)}`);
      registrarSalida();
      return result.sid;
    } catch (err) {
      console.error("[WhatsApp OUT] Falló el aviso por paciente con botones; se envía como texto:", err.message);
      await registrarFalloTwilio(to, "aviso_paciente_botones", err, idSesion);
    }
    return this.enviar(to, `${cuerpo}\n\nResponde 1 para Continuar o 2 para Prefiero llamar.`, idSesion);
  },

  async enviarLinkPago(telefono, { nombres, especialidad, fecha, hora, monto, linkProxy, idSesion = null }) {
    const to = telefono.startsWith("whatsapp:") ? telefono : `whatsapp:${telefono}`;
    const contentSid = process.env.TWILIO_CONTENT_SID_PAGO;

    if (await envioBloqueado(to)) {
      console.warn(`[WhatsApp OUT] Link de pago no enviado a ${consentimientoService.enmascararTelefono(to)}: sin consentimiento vigente.`);
      return null;
    }

    if (contentSid && !modoPrueba()) {
      try {
        const result = await twilioClient.messages.create({
          from: FROM,
          to,
          contentSid,
          contentVariables: JSON.stringify({
            "1": nombres,
            "2": especialidad,
            "3": fecha,
            "4": hora,
            "5": String(monto),
            "6": linkProxy,
          }),
        });
        console.log(`[WhatsApp PAGO] CTA enviado a ${consentimientoService.enmascararTelefono(to)} — SID: ${result.sid}`);
        whatsappLogsRepository
          .registrarSalida({ telefono: telefono.replace("whatsapp:", ""), mensaje: `[CTA_PAGO] ${especialidad} S/${monto}`, idSesion })
          .catch(() => {});
        return result.sid;
      } catch (err) {
        console.error("[WhatsApp PAGO] Error Content API, usando fallback texto:", err.message);
        await registrarFalloTwilio(to, "link_pago_boton", err, idSesion);
      }
    }

    const mensaje =
      `💳 *¡Tu link de pago está listo!*\n\n` +
      `• Especialidad: *${especialidad}*\n` +
      `• Fecha: *${fecha}*\n` +
      `• Hora: *${hora}*\n` +
      `• Monto: *S/ ${monto}*\n\n` +
      `👇 Toca el enlace para pagar:\n${linkProxy}\n\n` +
      `⏰ Este enlace vence en *2 horas*. No lo compartas.`;
    return this.enviar(telefono, mensaje, idSesion);
  },

  async enviar(telefono, mensaje, idSesion = null, { forzar = false, registrar = true } = {}) {
    if (!telefono) {
      console.warn("[WhatsApp OUT] Sin teléfono — mensaje no enviado.");
      return null;
    }

    const to = telefono.startsWith("whatsapp:")
      ? telefono
      : `whatsapp:${telefono}`;
    const mascara = consentimientoService.enmascararTelefono(to);

    if (!forzar && (await envioBloqueado(to))) {
      console.warn(`[WhatsApp OUT] Mensaje no enviado a ${mascara}: sin consentimiento vigente.`);
      return null;
    }

    try {
      const sid = modoPrueba()
        ? simularEnvio(to, "TEXTO", mensaje)
        : (await twilioClient.messages.create({ from: FROM, to, body: mensaje })).sid;
      if (!modoPrueba()) console.log(`[WhatsApp OUT] Enviado a ${mascara} — SID: ${sid}`);

      if (registrar) {
        whatsappLogsRepository.registrarSalida({ telefono: sinPrefijo(telefono), mensaje, idSesion }).catch(() => {});
      }

      return sid;
    } catch (err) {
      console.error(`[WhatsApp OUT]  Error enviando a ${mascara}:`, err.message);
      await registrarFalloTwilio(to, "envio_whatsapp", err, idSesion);
      console.error(`[WhatsApp OUT]    Código Twilio: ${err.code || "N/A"}`);
      console.error(`[WhatsApp OUT]    Status HTTP: ${err.status || "N/A"}`);
      console.error(`[WhatsApp OUT]    More info: ${err.moreInfo || "N/A"}`);

      if (err.code === 20003) {
        console.error(
          "[WhatsApp OUT] Código 20003 = credenciales incorrectas. " +
            "Revisa TWILIO_ACCOUNT_SID y TWILIO_AUTH_TOKEN en tu .env.",
        );
      }
      if (err.code === 63016 || err.code === 63015) {
        console.error(
          "[WhatsApp OUT] Este código indica que el número destino " +
            "NO se ha unido al WhatsApp Sandbox. El usuario debe enviar " +
            "el mensaje 'join <código>' al número de sandbox de Twilio " +
            "ANTES de que el bot pueda escribirle primero.",
        );
      }

      return null;
    }
  },
};

module.exports = whatsappService;
