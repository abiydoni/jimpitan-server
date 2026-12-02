"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const monitorController_1 = require("../controllers/monitorController");
const authMiddleware_1 = require("../middlewares/authMiddleware");
const router = (0, express_1.Router)();
router.get('/stats', monitorController_1.getStats);
router.post('/action', authMiddleware_1.verifyFirebaseToken, authMiddleware_1.requireSuperAdmin, monitorController_1.performAction);
exports.default = router;
