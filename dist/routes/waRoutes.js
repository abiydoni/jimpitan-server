"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const waController_1 = require("../controllers/waController");
const authMiddleware_1 = require("../middlewares/authMiddleware");
const router = (0, express_1.Router)();
router.use(authMiddleware_1.verifyFirebaseToken);
router.use(authMiddleware_1.requireSuperAdmin);
// Daftar Penerima KK
router.get('/recipients', waController_1.getRecipients);
// Konfigurasi Gateway & Template
router.get('/settings', waController_1.getSettings);
router.put('/settings', waController_1.updateSettings);
// Uji coba kirim pesan
router.post('/test', waController_1.testSend);
// Eksekusi Blasting Massal
router.post('/blast', waController_1.sendBlast);
// Riwayat Pengiriman
router.get('/history', waController_1.getBlastHistory);
router.delete('/history/:id', waController_1.deleteBlastHistory);
exports.default = router;
