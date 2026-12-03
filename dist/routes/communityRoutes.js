"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const communityController_1 = require("../controllers/communityController");
const authMiddleware_1 = require("../middlewares/authMiddleware");
const saasMiddleware_1 = require("../middlewares/saasMiddleware");
const router = (0, express_1.Router)();
router.use(authMiddleware_1.verifyFirebaseToken);
router.use(saasMiddleware_1.checkSubscription);
// Pengumuman & Agenda RT
router.get('/:villageId/announcements', communityController_1.getAnnouncements);
router.post('/:villageId/announcements', communityController_1.createAnnouncement);
router.put('/announcements/:id', communityController_1.updateAnnouncement);
router.delete('/announcements/:id', communityController_1.deleteAnnouncement);
// Kontak Penting & Darurat RT
router.get('/:villageId/emergency-contacts', communityController_1.getEmergencyContacts);
router.post('/:villageId/emergency-contacts', communityController_1.createEmergencyContact);
router.put('/emergency-contacts/:id', communityController_1.updateEmergencyContact);
router.delete('/emergency-contacts/:id', communityController_1.deleteEmergencyContact);
// Tombol Lapor Darurat
router.post('/:villageId/emergency-alert', communityController_1.sendEmergencyAlert);
exports.default = router;
