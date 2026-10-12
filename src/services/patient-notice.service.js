const avisosRepository = require("../repositories/patient-notices.repository");
const whatsappLogsRepository = require("../repositories/whatsapp-logs.repository");
const consentimientoService = require("./consent.service");

const PAYLOAD_CONTINUAR = "AVISO_PACIENTE_CONTINUAR";
const PAYLOAD_LLAMAR = "AVISO_PACIENTE_LLAMAR";
const TITULO_CONTINUAR = "Continuar";
const TITULO_LLAMAR = "Prefiero llamar";

function construirCuerpo() {
  return (
    `Los datos de la persona que se atenderá se usarán solo para gestionar su cita, ` +
    `conforme a nuestra política de privacidad: ${consentimientoService.urlPublica()}\n\n` +
    `Si la cita no es para ti, al continuar confirmas que cuentas con su autorización.`
  );
}

function interpretarRespuesta(payload, texto) {
  if (payload === PAYLOAD_CONTINUAR) return { eleccion: "CONTINUAR", payload };
  if (payload === PAYLOAD_LLAMAR) return { eleccion: "LLAMAR", payload };
  const t = consentimientoService.normalizar(texto);
  if (t === "1" || t === "continuar") return { eleccion: "CONTINUAR", payload: "TEXTO_1" };
  if (t === "2" || t === "prefiero llamar") return { eleccion: "LLAMAR", payload: "TEXTO_2" };
  return null;
}

function enmascararDni(dni) {
  return `****${String(dni).slice(-4)}`;
}

const avisoPacienteService = {
  PAYLOAD_CONTINUAR,
  PAYLOAD_LLAMAR,
  TITULO_CONTINUAR,
  TITULO_LLAMAR,
  construirCuerpo,
  interpretarRespuesta,
  enmascararDni,

  async yaInformado(telefono, dni, executor) {
    return avisosRepository.existe(telefono, dni, executor || undefined);
  },

  async registrarContinuar({ telefono, dni, version, payload, messageSid = null, idSesion = null }, executor) {
    await avisosRepository.registrarContinuar({ telefono, dni, version, payload, messageSid, idSesion }, executor || undefined);
  },

  async ocultarDniEnChat({ idSesion, dni, textoOriginal }, executor) {
    if (!idSesion || !dni) return 0;
    return whatsappLogsRepository.ocultarTextoEnSesion(
      { idSesion, texto: dni, textoOriginal: textoOriginal || dni, reemplazo: enmascararDni(dni) },
      executor || undefined,
    );
  },
};

module.exports = avisoPacienteService;
