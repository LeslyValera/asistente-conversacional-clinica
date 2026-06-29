const twilio = require("twilio");
const pool = require("../config/database");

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

const whatsappService = {
  async enviar(telefono, mensaje) {
    if (!telefono) {
      console.warn("[WhatsApp OUT] Sin teléfono — mensaje no enviado.");
      return null;
    }

    const to = telefono.startsWith("whatsapp:")
      ? telefono
      : `whatsapp:${telefono}`;

    try {
      const result = await twilioClient.messages.create({
        from: FROM,
        to,
        body: mensaje,
      });
      console.log(`[WhatsApp OUT] Enviado a ${to} — SID: ${result.sid}`);

      pool
        .query(
          `INSERT INTO Logs_WhatsApp (telefono, direccion, mensaje) VALUES ($1, 'OUT', $2)`,
          [telefono.replace("whatsapp:", ""), mensaje],
        )
        .catch(() => {});

      return result.sid;
    } catch (err) {
      console.error(`[WhatsApp OUT]  Error enviando a ${to}:`, err.message);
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
