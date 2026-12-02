"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const jadwalController_1 = require("../controllers/jadwalController");
const authMiddleware_1 = require("../middlewares/authMiddleware");
const router = (0, express_1.Router)();
router.use(authMiddleware_1.verifyFirebaseToken);
// /api/jadwal/:villageId
router.get('/:villageId', jadwalController_1.getSchedules);
// /api/jadwal/:villageId/:nik
router.post('/:villageId/:nik', jadwalController_1.updateSchedule);
exports.default = router;
