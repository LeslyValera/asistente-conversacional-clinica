const conversacion = require("../bot/conversation");

const whatsappController = {
  async recibirMensaje(req, res) {
    return conversacion.procesarMensaje(req, res);
  },
};

module.exports = whatsappController;
