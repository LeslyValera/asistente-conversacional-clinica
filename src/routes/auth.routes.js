const express = require("express");
const router = express.Router();

const authController = require("../controllers/auth.controller");
const { requireAuth } = require("../middleware/auth.middleware");
const { loginRateLimiter } = require("../middleware/rate-limit.middleware");

router.post("/login", loginRateLimiter, authController.login);
router.get("/me", requireAuth, authController.me);

module.exports = router;