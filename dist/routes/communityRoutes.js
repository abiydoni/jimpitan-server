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
// Lapor Warga / Pengaduan & Aspirasi Lingkungan
router.get('/:villageId/reports', communityController_1.getCitizenReports);
router.post('/:villageId/reports', communityController_1.createCitizenReport);
router.put('/reports/:id/status', communityController_1.updateCitizenReportStatus);
router.delete('/reports/:id', communityController_1.deleteCitizenReport);
// Pengajuan Surat Pengantar RT Online
router.get('/:villageId/letters', communityController_1.getLetterRequests);
router.post('/:villageId/letters', communityController_1.createLetterRequest);
router.put('/letters/:id/status', communityController_1.updateLetterRequestStatus);
router.delete('/letters/:id', communityController_1.deleteLetterRequest);
// Izin / Tukar Jadwal Ronda
router.get('/:villageId/schedule-swaps', communityController_1.getScheduleSwaps);
router.post('/:villageId/schedule-swaps', communityController_1.createScheduleSwap);
router.put('/schedule-swaps/:id/status', communityController_1.updateScheduleSwapStatus);
router.delete('/schedule-swaps/:id', communityController_1.deleteScheduleSwap);
exports.default = router;
