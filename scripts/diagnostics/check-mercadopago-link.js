
require("dotenv").config();
const paymentService = require("../../src/services/mercado-pago.service");

async function probar() {
  console.log("Probando generación de link de Mercado Pago...\n");
  console.log("MP_ACCESS_TOKEN configurado:", process.env.MP_ACCESS_TOKEN ? "Sí (oculto)" : "❌ NO CONFIGURADO");
  console.log("MP_BUYER_EMAIL:", process.env.MP_BUYER_EMAIL || "❌ NO CONFIGURADO");
  console.log("BACKEND_URL:", process.env.BACKEND_URL || "❌ NO CONFIGURADO");
  console.log("");

  const link = await paymentService.generarEnlaceCobro(
    "12345678",
    "Medicina General",
    150.00
  );

  if (link) {
    console.log("\n✅ Link generado exitosamente:");
    console.log(link);
    console.log("\nAbre ese link en el navegador y paga con:");
    console.log("  --- Visa (Perú) ---");
    console.log("  Tarjeta:   4009 1753 3280 6176");
    console.log("  Titular:   APRO");
    console.log("  Vencim.:   11/30");
    console.log("  CVV:       123");
    console.log("  Documento: 12345678");
    console.log("");
    console.log("  --- Mastercard (Perú) ---");
    console.log("  Tarjeta:   5031 7557 3453 0604");
    console.log("  Titular:   APRO");
    console.log("  Vencim.:   11/30");
    console.log("  CVV:       123");
    console.log("  Documento: 12345678");
  } else {
    console.log("\n❌ No se generó el link. Revisa los logs de error arriba.");
  }

  process.exit(0);
}

probar();
