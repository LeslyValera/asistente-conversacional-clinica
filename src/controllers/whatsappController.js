const { twiml } = require("twilio");
const aiService = require("../services/aiService");
const paymentService = require("../services/paymentService");
const pool = require("../config/database");

const sesiones = {};

const whatsappController = {
  async recibirMensaje(req, res) {
    console.log("Twilio acaba de tocar la puerta de Render!");
    console.log("Mensaje recibido:", req.body.Body);
    console.log("Remitente:", req.body.From);

    const mensajePaciente = (req.body.Body || "").trim();
    const telefonoPaciente = req.body.From;
    const response = new twiml.MessagingResponse();
    const mensajePaciente = (req.body.Body || "").trim();
    const telefonoPaciente = req.body.From;
    const response = new twiml.MessagingResponse();

    // Inicializar sesión si es la primera vez
    if (!sesiones[telefonoPaciente]) {
      sesiones[telefonoPaciente] = { estado: "inicio", especialidad: null };
    }
    const sesion = sesiones[telefonoPaciente];

    try {
      const esDNI = /^\d{8}$/.test(mensajePaciente);

      if (esDNI) {
        const dni = mensajePaciente;

        const citaExistente = await pool.query(
          `SELECT id FROM Citas
           WHERE dni_paciente = $1
             AND estado_cita IN ('PENDIENTE_COORDINACION', 'PENDIENTE_CARTA')
           ORDER BY id DESC LIMIT 1`,
          [dni]
        );

        if (citaExistente.rows.length > 0) {
          response.message(
            `Ya tienes una cita en proceso (Ref. #${citaExistente.rows[0].id}). ` +
            `Nuestro equipo se comunicará contigo pronto para confirmarla. ` +
            `Si tienes dudas, llámanos al (044) 284331.`
          );
        } else {
          const especialidad = sesion.especialidad || "Medicina General";

          response.message(`Identidad recibida. Generando tu enlace de pago para ${especialidad}...`);

          const linkPago = await paymentService.generarEnlaceCobro(dni, especialidad);

          if (linkPago) {
            response.message(
              `💳 *Tu enlace de pago seguro está listo:*\n\n` +
              `🔗 ${linkPago}\n\n` +
              `Monto: *S/ 150.00*\n` +
              `En cuanto completes el pago, nuestro sistema registrará tu cita automáticamente. ✅`
            );
            sesiones[telefonoPaciente] = { estado: "pago_generado", especialidad };
          } else {
            response.message(
              "Lo sentimos, tuvimos un inconveniente al generar el enlace de pago. " +
              "Por favor llámanos al (044) 284331 o al (044) 272410."
            );
          }
        }

      } else {
        const respuestaIA = await aiService.procesarMensaje(mensajePaciente, sesion);

        const especialidadesConocidas = [
          "Pediatría", "Ginecología", "Oftalmología", "Gastroenterología",
          "Traumatología", "Urología", "Neurocirugía", "Cirugía Plástica",
          "Otorrinolaringología", "Medicina General",
        ];
        for (const esp of especialidadesConocidas) {
          if (mensajePaciente.toLowerCase().includes(esp.toLowerCase())) {
            sesiones[telefonoPaciente].especialidad = esp;
            break;
          }
        }

        response.message(respuestaIA);
      }

      res.type("text/xml");
      return res.send(response.toString());

    } catch (error) {
      console.error("[WhatsApp] Error procesando mensaje:", error.message);
      response.message(
        "Hubo un error interno. Por favor intenta de nuevo o llámanos al (044) 284331."
      );
      res.type("text/xml");
      return res.send(response.toString());
    }
  },
};

module.exports = whatsappController;