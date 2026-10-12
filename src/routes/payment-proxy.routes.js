const express = require("express");
const router = express.Router();

const paymentProxyController = require("../controllers/payment-proxy.controller");

router.get("/:token", paymentProxyController.abrirEnlacePago);

module.exports = router;
