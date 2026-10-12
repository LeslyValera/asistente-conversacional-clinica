const { MercadoPagoConfig, Preference } = require("mercadopago");

const client = new MercadoPagoConfig({
  accessToken: process.env.MP_ACCESS_TOKEN,
  options: { timeout: 5000 },
});

function toLocalISO(date) {
  const offset = -date.getTimezoneOffset();
  const sign = offset >= 0 ? "+" : "-";
  const abs = Math.abs(offset);
  const p = (n) => String(n).padStart(2, "0");
  return (
    date.getFullYear() + "-" + p(date.getMonth() + 1) + "-" + p(date.getDate()) +
    "T" + p(date.getHours()) + ":" + p(date.getMinutes()) + ":" + p(date.getSeconds()) +
    "." + String(date.getMilliseconds()).padStart(3, "0") +
    sign + p(Math.floor(abs / 60)) + ":" + p(abs % 60)
  );
}

const paymentService = {
  async generarEnlaceCobro(dni, especialidad, monto = 150.00) {
    try {
      const preference = new Preference(client);

      const body = {
        items: [
          {
            id: `CITA-${dni}-${Date.now()}`,
            title: `Consulta Médica Particular - ${especialidad}`,
            description: "Clínica Fátima · Pago de consulta",
            category_id: "services",
            quantity: 1,
            currency_id: "PEN",
            unit_price: monto,
          },
        ],

        payer: {
          email: process.env.MP_BUYER_EMAIL,
        },

        external_reference: `DNI-${dni}`,

        notification_url: `${process.env.BACKEND_URL}/api/webhook-pago`,

        expires: true,
        expiration_date_from: toLocalISO(new Date()),
        expiration_date_to: toLocalISO(new Date(Date.now() + 24 * 60 * 60 * 1000)),

        metadata: {
          dni_paciente: dni,
          especialidad: especialidad,
          fuente: "dashboard_coordinacion",
        },
      };

      const result = await preference.create({ body });

      console.log(`[MP] Preferencia creada para DNI ${dni}:`, result.id);

      return result.sandbox_init_point;

    } catch (error) {
      console.error("[MP] Error al generar preferencia de pago:", error.message);
      if (error.cause) console.error("[MP] Causa:", JSON.stringify(error.cause, null, 2));
      if (error.status) console.error("[MP] HTTP Status:", error.status);
      await require("./incidents.service").registrar({
        tipo: "MERCADO_PAGO",
        pasoSesion: "crear_preferencia",
        dni,
        mensaje: `No se pudo crear el enlace de pago de ${especialidad}: ${error.message}`,
        codigo: error.status,
      });
      return null;
    }
  },
};

module.exports = paymentService;
