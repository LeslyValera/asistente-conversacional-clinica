const citasRepository = require("../repositories/appointments.repository");
const { paginaError } = require("../views/payment-page.view");

const paymentProxyController = {
  async abrirEnlacePago(req, res) {
    const { token } = req.params;

    if (!token || !/^[a-f0-9]{64}$/.test(token)) {
      return res.status(400).send(paginaError("Enlace no válido", "El enlace que usaste no tiene el formato correcto."));
    }

    try {
      const cita = await citasRepository.buscarPorTokenPago(token);

      if (!cita) {
        return res.status(404).send(paginaError("Enlace no válido", "Este enlace de pago no existe o ya fue desactivado."));
      }

      const { estado_cita, link_mp_real, token_pago_expira, pago_confirmado } = cita;

      if (pago_confirmado || estado_cita === "CITA_COORDINADA" || estado_cita === "CONFIRMADA") {
        return res.status(200).send(paginaError(
          "Pago ya realizado",
          "Esta cita ya fue pagada correctamente. No es necesario volver a pagar.",
          "success",
        ));
      }

      if (new Date() > new Date(token_pago_expira)) {
        return res.status(410).send(paginaError(
          "Enlace expirado",
          'Este enlace de pago ya venció (válido por 2 horas). Escribe <b>"regenerar"</b> en el chat de WhatsApp para obtener uno nuevo.',
        ));
      }

      if (estado_cita !== "PENDIENTE_PAGO") {
        return res.status(400).send(paginaError(
          "Enlace no disponible",
          `La cita no está en estado de pago en este momento. Llámanos al (044) 284331 para ayudarte.`,
        ));
      }

      return res.redirect(link_mp_real);

    } catch (err) {
      console.error("[ProxyPago] Error:", err.message);
      return res.status(500).send(paginaError("Error interno", "Ocurrió un error inesperado. Por favor llama al (044) 284331."));
    }
  },
};

module.exports = paymentProxyController;
