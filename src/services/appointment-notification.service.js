const whatsappService = require("./whatsapp.service");
const fechas = require("../utils/dates");

function mensajeDe(tipo, { nombres, nombre_especialidad, tarifa_aplicada, fecha_cita, hora_inicio, medico }) {
  const fechaLeg = fechas.formatFechaLarga(fecha_cita);
  const hora = fechas.formatHora12(hora_inicio);
  const conMedico = medico ? ` con *${medico}*` : "";
  const lineaMedico = medico ? `🩺 *${medico}*\n` : "";

  switch (tipo) {
    case "preguntar_canal_pago":
      return (
        `¡Hola ${nombres}! 👋\n\nTu cita de *${nombre_especialidad}*${conMedico} fue coordinada para el ` +
        `*${fechaLeg}* a las *${hora}*.\n\n` +
        `¿Cómo deseas pagar tu consulta de *S/ ${parseFloat(tarifa_aplicada || 150).toFixed(2)}*?\n\n` +
        `1️⃣ *Pago digital* — te enviamos un link de Mercado Pago. Debes pagar dentro ` +
        `de las próximas *24 horas* para asegurar tu cupo.\n` +
        `2️⃣ *Pago presencial* — pagas en Caja el día de tu cita.\n\n` +
        `Responde con el número de tu elección.`
      );
    case "coordinada_pendiente_carta":
      return (
        `¡Hola ${nombres}! 👋\n\nTu cita de *${nombre_especialidad}*${conMedico} fue programada para el ` +
        `*${fechaLeg}* a las *${hora}*.\n\n` +
        `🔄 Estamos tramitando la aprobación de tu *Carta de Garantía* con la aseguradora ` +
        `(proceso de 1 a 3 días hábiles). Te confirmaremos en cuanto sea aprobada.`
      );
    case "carta_aprobada":
      return (
        `¡Hola ${nombres}! ✅\n\nTu *Carta de Garantía* fue aprobada.\n\n${lineaMedico}📅 *${fechaLeg}*\n🕐 *${hora}*\n\n` +
        `Llega 10 min antes con tu DNI y carnet del seguro. 🏥`
      );
    case "reprogramada":
      return (
        `Hola ${nombres}, te informamos que tu cita de *${nombre_especialidad}* fue reprogramada ` +
        `para el *${fechaLeg}* a las *${hora}*${conMedico}.\n\n` +
        `Si tienes alguna duda, llámanos al (044) 284331.`
      );
    case "no_asistio":
      return (
        `Hola ${nombres}, lamentamos que no pudieras asistir. 😔\n\n` +
        `Tu consulta sigue registrada. Si deseas *reagendar*, escríbenos o llama al (044) 284331.`
      );
    default:
      return null;
  }
}

function enviarAsync(tipo, datos) {
  setImmediate(async () => {
    try {
      const mensaje = mensajeDe(tipo, datos);
      if (mensaje) await whatsappService.enviar(datos.telefono, mensaje);
    } catch (err) {
      console.error("[enviarNotificacionAsync] Error:", err.message);
    }
  });
}

module.exports = { enviarAsync };
