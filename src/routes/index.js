const express = require("express");
const router = express.Router();

router.use(require("./webhooks.routes"));
router.use(require("./voice-agent.routes"));
router.use(require("./appointments.routes"));
router.use(require("./doctors.routes"));
router.use(require("./specialties.routes"));
router.use(require("./reassignment.routes"));
router.use(require("./privacy.routes"));
router.use(require("./reports.routes"));
router.use(require("./monitoring.routes"));
router.use(require("./pending-requests.routes"));
router.use(require("./users.routes"));

module.exports = router;
