const twilio = require("twilio");

const twilioClient = twilio(
  process.env.TWILIO_ACCOUNT_SID,
  process.env.TWILIO_AUTH_TOKEN
);

const FROM = process.env.TWILIO_WHATSAPP_FROM || "whatsapp:+14155238886";

const whatsappService = {
  /**
   * @param {string} telefono
   * @param {string} mensaje
   */
  async enviar(telefono, mensaje) {
    if (!telefono) {
      console.warn("[WhatsApp OUT] Sin teléfono — mensaje no enviado.");
      return null;
    }

    const to = telefono.startsWith("whatsapp:") ? telefono : `whatsapp:${telefono}`;

    try {
      const result = await twilioClient.messages.create({ from: FROM, to, body: mensaje });
      console.log(`[WhatsApp OUT] ✅ Enviado a ${to} — SID: ${result.sid}`);
      return result.sid;
    } catch (err) {
      console.error(`[WhatsApp OUT] ❌ Error enviando a ${to}:`, err.message);
      return null;
    }
  },
};

module.exports = whatsappService;