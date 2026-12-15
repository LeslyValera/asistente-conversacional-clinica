require("dotenv").config();
const twilio = require("twilio");

const client = twilio(
  process.env.TWILIO_ACCOUNT_SID,
  process.env.TWILIO_AUTH_TOKEN,
);

async function crearTemplate() {
  try {
    const template = await client.content.v1.contents.create({
      friendlyName: "link_pago_cita_fatima",
      language: "es",
      types: {
        "twilio/call-to-action": {
          body:
            "Hola {{1}}, tu cita de *{{2}}* está lista para pagar.\n\n" +
            "📅 Fecha: {{3}}\n" +
            "🕐 Hora: {{4}}\n" +
            "💰 Monto: S/ {{5}}\n\n" +
            "⏰ Este enlace vence en *2 horas*. No lo compartas.",
          actions: [
            {
              type: "URL",
              title: "Pagar ahora",
              url: "{{6}}",
            },
          ],
        },
      },
    });

    console.log("\n✅ Template creado exitosamente:");
    console.log("   Nombre :", template.friendlyName);
    console.log("   SID    :", template.sid);
    console.log("\nAgrega esta línea a tu .env:");
    console.log(`TWILIO_CONTENT_SID_PAGO=${template.sid}`);
    console.log("\nNota: Para WhatsApp Business (no sandbox) el template");
    console.log("necesita aprobación de Meta (24-48 h hábiles).");
  } catch (err) {
    console.error("❌ Error creando template:", err.message);
    if (err.code) console.error("   Código Twilio:", err.code);
    process.exit(1);
  }
}

crearTemplate();
