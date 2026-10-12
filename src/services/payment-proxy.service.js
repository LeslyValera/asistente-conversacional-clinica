const crypto = require("crypto");
const citasRepository = require("../repositories/appointments.repository");

const proxyPagoService = {
  async generarProxyPago(citaId, linkMpReal) {
    const token = crypto.randomBytes(32).toString("hex");
    await citasRepository.guardarEnlacePago({ id: citaId, token, linkMp: linkMpReal });

    return `${process.env.BACKEND_URL}/pago/${token}`;
  },
};

module.exports = proxyPagoService;
