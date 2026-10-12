const twilio = require("twilio");

function urlsCandidatas(req) {
  const urls = [];
  const base = (process.env.BACKEND_URL || "").replace(/\/+$/, "");
  if (base) urls.push(`${base}${req.originalUrl}`);
  const host = req.get("host");
  if (host) urls.push(`${req.protocol}://${host}${req.originalUrl}`);
  return [...new Set(urls)];
}

function requireTwilioSignature(req, res, next) {
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  const firma = req.get("X-Twilio-Signature");

  if (!authToken) {
    console.error("[Twilio] TWILIO_AUTH_TOKEN no está definido: no se puede verificar el webhook.");
    return res.status(503).type("text/plain").send("Servicio no disponible.");
  }

  const valida =
    Boolean(firma) &&
    urlsCandidatas(req).some((url) => twilio.validateRequest(authToken, firma, url, req.body || {}));

  if (!valida) {
    console.warn(`[Twilio] Petición rechazada en ${req.originalUrl}: ${firma ? "firma inválida" : "sin firma"}.`);
    return res.status(403).type("text/plain").send("Firma no válida.");
  }

  return next();
}

module.exports = { requireTwilioSignature };
