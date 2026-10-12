const whatsappService = require("../services/whatsapp.service");
const consentimientoService = require("../services/consent.service");
const { MENSAJES_CONSENTIMIENTO } = require("./messages");
const { sesiones } = require("./sessions");

const MINUTOS_PENDIENTE_CONSENTIMIENTO = 30;
const pendientesConsentimiento = new Map();

function enviarSinRegistro(telefonoWA, mensaje) {
  return whatsappService.enviar(telefonoWA, mensaje, null, {
    forzar: true,
    registrar: false,
  });
}

function obtenerPendiente(telefonoWA) {
  const pendiente = pendientesConsentimiento.get(telefonoWA);
  if (!pendiente) return null;
  if (
    Date.now() - pendiente.creado >
    MINUTOS_PENDIENTE_CONSENTIMIENTO * 60 * 1000
  ) {
    pendientesConsentimiento.delete(telefonoWA);
    return null;
  }
  return pendiente;
}

async function enviarAviso(telefonoWA, vigente, texto) {
  const aviso = {
    texto,
    version: vigente.version,
    creado: Date.now(),
    respondido: false,
    sid: null,
  };
  pendientesConsentimiento.set(telefonoWA, aviso);
  aviso.sid = await whatsappService.enviarConsentimiento(telefonoWA, vigente);
}

function avisoSigueAbierto(pendiente, ultima, vigente, sidRespondido) {
  if (pendiente) {
    if (pendiente.respondido) return false;
    return !(sidRespondido && pendiente.sid && sidRespondido !== pendiente.sid);
  }
  return !ultima || Number(ultima.version) < Number(vigente.version);
}

async function gestionarConsentimiento(req, telefonoWA, telefono, texto) {
  const messageSid = req.body.MessageSid || null;
  const payloadBoton = String(req.body.ButtonPayload || "").slice(0, 64);
  const vigente = await consentimientoService.obtenerVigente();

  if (!vigente) {
    await enviarSinRegistro(telefonoWA, MENSAJES_CONSENTIMIENTO.sinPolitica);
    return { detener: true };
  }

  const ultima = await consentimientoService.ultimaDecision(telefono);

  if (consentimientoService.esRevocacion(texto)) {
    await consentimientoService.registrar({
      telefono,
      version: ultima?.version ?? vigente.version,
      decision: "REVOCO",
      messageSid,
    });
    await consentimientoService.anonimizarChat(telefono);
    sesiones.delete(telefonoWA);
    pendientesConsentimiento.delete(telefonoWA);
    await enviarSinRegistro(telefonoWA, MENSAJES_CONSENTIMIENTO.revocado);
    return { detener: true };
  }

  const requiere = consentimientoService.requiereConsentimiento(
    ultima,
    vigente,
  );
  const pendiente = obtenerPendiente(telefonoWA);
  const avisoAbierto = pendiente && !pendiente.respondido ? pendiente : null;

  let respuesta = consentimientoService.parsearPayload(payloadBoton);
  let payload = payloadBoton || null;
  if (!respuesta && avisoAbierto && ["1", "2"].includes(texto)) {
    respuesta = {
      decision: texto === "1" ? "ACEPTO" : "RECHAZO",
      version: avisoAbierto.version,
    };
    payload = `TEXTO_${texto}_v${avisoAbierto.version}`;
  }

  if (respuesta) {
    if (respuesta.version !== vigente.version) {
      await enviarSinRegistro(
        telefonoWA,
        MENSAJES_CONSENTIMIENTO.versionAnterior,
      );
      if (requiere)
        await enviarAviso(telefonoWA, vigente, avisoAbierto?.texto || "hola");
      return { detener: true };
    }

    if (
      !avisoSigueAbierto(
        pendiente,
        ultima,
        vigente,
        req.body.OriginalRepliedMessageSid,
      )
    ) {
      if (!requiere) {
        await enviarSinRegistro(
          telefonoWA,
          MENSAJES_CONSENTIMIENTO.yaRegistrado,
        );
      } else {
        await enviarSinRegistro(
          telefonoWA,
          MENSAJES_CONSENTIMIENTO.avisoYaRespondido,
        );
        await enviarAviso(telefonoWA, vigente, "hola");
      }
      return { detener: true };
    }

    pendientesConsentimiento.set(telefonoWA, {
      ...(avisoAbierto || {}),
      version: vigente.version,
      creado: Date.now(),
      respondido: true,
    });

    await consentimientoService.registrar({
      telefono,
      version: vigente.version,
      decision: respuesta.decision,
      messageSid,
      payload,
    });

    if (respuesta.decision === "RECHAZO") {
      sesiones.delete(telefonoWA);
      await enviarSinRegistro(telefonoWA, MENSAJES_CONSENTIMIENTO.rechazo);
      return { detener: true };
    }
    return { detener: false, textoReanudar: avisoAbierto?.texto || "hola" };
  }

  if (!requiere) return { detener: false };

  sesiones.delete(telefonoWA);
  if (avisoAbierto) {
    await enviarSinRegistro(telefonoWA, MENSAJES_CONSENTIMIENTO.reofrecer);
    await enviarAviso(telefonoWA, vigente, avisoAbierto.texto);
  } else {
    await enviarAviso(telefonoWA, vigente, texto);
  }
  return { detener: true };
}

module.exports = { gestionarConsentimiento };
