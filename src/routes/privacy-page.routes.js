const express = require("express");
const router = express.Router();

const privacyPageController = require("../controllers/privacy-page.controller");

router.get("/", privacyPageController.mostrarVigente);
router.get("/v/:version", privacyPageController.mostrarVersion);

module.exports = router;
