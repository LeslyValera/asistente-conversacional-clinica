const { twiml } = require("twilio");
const aiService = require("../services/ai.service");
const pacienteIdentidadService = require("../services/patient-identity.service");
const whatsappService = require("../services/whatsapp.service");
const especialidadesService = require("../services/specialties.service");
const consentimientoService = require("../services/consent.service");
const incidenciasService = require("../services/incidents.service");
const whatsappLogsRepository = require("../repositories/whatsapp-logs.repository");
const { sesiones, nuevaSesion } = require("./sessions");
const { enviarRespuesta } = require("./reply");
const { atenderPagosDeFamilia } = require("./family-payments");
const { confirmarCambioFlujo, atajosDuranteElFlujo } = require("./flow-control");
const { gestionarConsentimiento } = require("./consent-gate");

const PASOS = Object.assign({}, require("./steps/intent").pasos, require("./steps/patient").pasos, require("./steps/soat").pasos, require("./steps/specialty").pasos, require("./steps/schedule").pasos);

async function ejecutarPaso(ctx) {
  const paso = PASOS[ctx.s.paso];
  if (paso) return paso(ctx);
  const iaResp = await aiService.procesarMensaje(ctx.texto);
  ctx.resp.message(iaResp);
  return null;
}

const colasPorTelefono = new Map();

function procesarEnOrden(clave, tarea) {
  const anterior = colasPorTelefono.get(clave) || Promise.resolve();
  const actual = anterior.then(tarea, tarea);
  const fin = actual.catch(() => {});
  colasPorTelefono.set(clave, fin);
  fin.then(() => {
    if (colasPorTelefono.get(clave) === fin) colasPorTelefono.delete(clave);
  });
  return actual;
}

function procesarMensaje(req, res) {
  return procesarEnOrden(req.body.From || "", () => atenderMensaje(req, res));
}

async function atenderMensaje(req, res) {
  const startTime = Date.now();
  let texto = (req.body.Body || "").trim();
  const payloadBoton = String(req.body.ButtonPayload || "").slice(0, 64);
  const telefonoWA = req.body.From || "";
  const telefono = telefonoWA.replace("whatsapp:", "");
  const resp = new twiml.MessagingResponse();

  console.log(`[WhatsApp IN] De: ${consentimientoService.enmascararTelefono(telefono)}`);

  try {
    const consentimiento = await gestionarConsentimiento(req, telefonoWA, telefono, texto);
    if (consentimiento.detener) {
      return res.type("text/xml").status(200).send("<Response></Response>");
    }
    if (consentimiento.textoReanudar) texto = consentimiento.textoReanudar;
  } catch (err) {
    console.error("[WhatsApp] Error verificando el consentimiento:", err.message);
    const { mensaje } = await incidenciasService.desdeError(err, { pasoSesion: "consentimiento", telefono });
    await whatsappService.enviar(telefonoWA, mensaje, null, { forzar: true, registrar: false });
    return res.type("text/xml").status(200).send("<Response></Response>");
  }

  await especialidadesService.refrescarSiVencido();

  if (!sesiones.has(telefonoWA)) {
    sesiones.set(telefonoWA, nuevaSesion());
    console.log(`[WhatsApp] Nueva sesión creada para ${consentimientoService.enmascararTelefono(telefono)}`);
  }
  const s = sesiones.get(telefonoWA);
  s.telefono = telefono;
  console.log(
    `[WhatsApp] Paso actual: ${s.paso} | Tipo: ${s.tipoPaciente || "ninguno"}`,
  );

  whatsappLogsRepository
    .registrarEntrada({ telefono, mensaje: texto, paso: s.paso, idSesion: s.idSesion })
    .catch(() => {});

  try {
    const pacientesVinculados =
      await pacienteIdentidadService.buscarPacientesPorTelefono(telefono);

    const ctx = { req, s, texto, payloadBoton, telefono, telefonoWA, resp };
    const salida =
      (pacientesVinculados.length > 0 ? await atenderPagosDeFamilia(ctx, pacientesVinculados) : null) ||
      (s.paso === "confirmar_cambio_flujo" ? await confirmarCambioFlujo(ctx) : null) ||
      (await atajosDuranteElFlujo(ctx)) ||
      (await ejecutarPaso(ctx));
    if (salida?.responder) return enviarRespuesta(res, resp, telefonoWA, salida.idSesion);

    const tiempoMs = Date.now() - startTime;
    whatsappLogsRepository.registrarTiempoRespuesta({ telefono, milisegundos: tiempoMs }).catch(() => {});

    console.log(
      `[WhatsApp OUT] Paso: ${s.paso} | Tiempo: ${tiempoMs}ms | Telefono: ${consentimientoService.enmascararTelefono(telefono)}`,
    );

    return enviarRespuesta(res, resp, telefonoWA, s.idSesion);
  } catch (err) {
    console.error("[WhatsApp] Error en recibirMensaje:", err.message);
    console.error("[WhatsApp] Constraint violado:", err.constraint || "N/A");
    console.error("[WhatsApp] Paso de la sesión al fallar:", s.paso);
    console.error("[WhatsApp] Stack:", err.stack);

    const { mensaje } = await incidenciasService.desdeError(err, {
      pasoSesion: s.paso,
      telefono,
      idSesion: s.idSesion,
      dni: s.dniPaciente,
    });

    resp.message(mensaje);
    return enviarRespuesta(res, resp, telefonoWA, s.idSesion);
  }
}

module.exports = { procesarMensaje };
