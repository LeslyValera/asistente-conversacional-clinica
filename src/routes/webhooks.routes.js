const express = require("express");
const router = express.Router();

const whatsappController = require("../controllers/whatsapp.controller");
const paymentsController = require("../controllers/payments.controller");
const { requireTwilioSignature } = require("../middleware/twilio-signature.middleware");

router.post("/whatsapp", requireTwilioSignature, whatsappController.recibirMensaje);
router.post("/webhook-pago", paymentsController.recibirWebhook);
router.get("/webhook-pago", paymentsController.recibirWebhook);

module.exports = router;
