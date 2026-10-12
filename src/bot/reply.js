const whatsappService = require("../services/whatsapp.service");
const { sesiones } = require("./sessions");

function responder(idSesion) {
  return { responder: true, idSesion };
}

async function enviarRespuesta(res, resp, telefonoWA, idSesion) {
  const sesion = idSesion || sesiones.get(telefonoWA)?.idSesion || null;
  const xml = resp.toString();
  const matches = xml.match(/<Message[^>]*>([\s\S]*?)<\/Message>/g) || [];
  for (const m of matches) {
    const body = m.replace(/<Message[^>]*>|<\/Message>/g, "").trim();
    if (body) await whatsappService.enviar(telefonoWA, body, sesion);
  }
  res.type("text/xml").status(200).send("<Response></Response>");
}

module.exports = { responder, enviarRespuesta };
