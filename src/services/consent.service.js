const crypto = require("crypto");
const politicasRepository = require("../repositories/privacy-policies.repository");
const consentimientosRepository = require("../repositories/consents.repository");
const whatsappLogsRepository = require("../repositories/whatsapp-logs.repository");

const MARCA_EJEMPLO = "EJEMPLO – validar con asesor legal";
const LIMITE_CUERPO_WHATSAPP = 1024;
const PREFIJO_PAYLOAD = "CONSENT";

const PALABRAS_REVOCACION = [
  "revocar",
  "revoco",
  "revocar consentimiento",
  "borrar mis datos",
  "eliminar mis datos",
  "borra mis datos",
  "elimina mis datos",
];

function normalizar(texto) {
  return String(texto || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function enmascararTelefono(telefono) {
  const digitos = String(telefono || "").replace(/\D/g, "");
  return digitos.length >= 4 ? `***${digitos.slice(-4)}` : "***";
}

function urlPublica() {
  const base = process.env.PRIVACIDAD_URL_PUBLICA || `${process.env.BACKEND_URL || ""}/privacidad`;
  return base.replace(/\/+$/, "");
}

function construirCuerpoWhatsapp(resumenChat) {
  return `${String(resumenChat || "").trim()}\n\nPolítica completa: ${urlPublica()}`;
}

function payloadDe(decision, version) {
  return `${PREFIJO_PAYLOAD}_${decision}_v${version}`;
}

function parsearPayload(payload) {
  const m = /^CONSENT_(ACEPTO|RECHAZO)_v(\d+)$/.exec(String(payload || ""));
  return m ? { decision: m[1], version: Number(m[2]) } : null;
}

function esRevocacion(texto) {
  const t = normalizar(texto);
  return PALABRAS_REVOCACION.some((p) => t === p || t.startsWith(`${p} `));
}

function requiereConsentimiento(ultima, vigente) {
  if (!vigente) return true;
  if (!ultima) return true;
  if (ultima.decision !== "ACEPTO") return true;
  return Number(ultima.version) < Number(vigente.version);
}

const consentimientoService = {
  MARCA_EJEMPLO,
  LIMITE_CUERPO_WHATSAPP,
  normalizar,
  enmascararTelefono,
  urlPublica,
  construirCuerpoWhatsapp,
  payloadDe,
  parsearPayload,
  esRevocacion,
  requiereConsentimiento,

  async obtenerVigente(executor) {
    return politicasRepository.obtenerVigenteParaChat(executor || undefined);
  },

  async ultimaDecision(telefono, executor) {
    return consentimientosRepository.ultimaDecision(telefono, executor || undefined);
  },

  async bloqueaEnvios(telefono, executor) {
    const ultima = await this.ultimaDecision(telefono, executor);
    return Boolean(ultima) && ultima.decision !== "ACEPTO";
  },

  async registrar({ telefono, version, decision, messageSid = null, payload = null }, executor) {
    await consentimientosRepository.registrar({ telefono, version, decision, messageSid, payload }, executor || undefined);
  },

  async anonimizarChat(telefono, executor) {
    const secreto = process.env.ANONIMIZACION_SECRETO || crypto.randomBytes(32).toString("hex");
    const alias = `anon-${crypto.createHmac("sha256", secreto).update(telefono).digest("hex").slice(0, 16)}`;
    return whatsappLogsRepository.anonimizarTelefono({ telefono, alias }, executor || undefined);
  },
};

module.exports = consentimientoService;
