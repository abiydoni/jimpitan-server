"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const saasController_1 = require("../controllers/saasController");
const authMiddleware_1 = require("../middlewares/authMiddleware");
const router = (0, express_1.Router)();
// Seluruh endpoint SaaS wajib login (Firebase Token)
router.use(authMiddleware_1.verifyFirebaseToken);
// ==========================================
// RUTE SUPERADMIN (Manajemen SaaS)
// ==========================================
// Settings (GET diakses APK untuk rekening & pajak; PUT khusus Super Admin)
router.get('/settings', saasController_1.getSaasSettings);
router.put('/settings', authMiddleware_1.requireSuperAdmin, saasController_1.updateSaasSettings);
// Plans (GET diakses APK untuk pilih paket; write khusus Super Admin)
router.get('/plans', saasController_1.getPlans);
router.post('/plans', authMiddleware_1.requireSuperAdmin, saasController_1.createPlan);
router.put('/plans/:id', authMiddleware_1.requireSuperAdmin, saasController_1.updatePlan);
router.delete('/plans/:id', authMiddleware_1.requireSuperAdmin, saasController_1.deletePlan);
// Subscriptions (Khusus Super Admin)
router.get('/subscriptions', authMiddleware_1.requireSuperAdmin, saasController_1.getVillageSubscriptions);
router.post('/subscriptions/assign', authMiddleware_1.requireSuperAdmin, saasController_1.assignSubscription);
router.put('/subscriptions/:villageId', authMiddleware_1.requireSuperAdmin, saasController_1.updateSubscription);
router.get('/cleanup-expired/preview', authMiddleware_1.requireSuperAdmin, saasController_1.previewExpiredSuspendedVillages);
router.post('/cleanup-expired/execute', authMiddleware_1.requireSuperAdmin, saasController_1.cleanupExpiredSuspendedVillages);
// Invoices (Khusus Super Admin)
router.get('/invoices', authMiddleware_1.requireSuperAdmin, saasController_1.getAllInvoices);
router.post('/invoices/:id/approve', authMiddleware_1.requireSuperAdmin, saasController_1.approvePayment);
router.post('/invoices/:id/reject', authMiddleware_1.requireSuperAdmin, saasController_1.rejectPayment);
router.post('/invoices/:id/resend-notification', authMiddleware_1.requireSuperAdmin, saasController_1.resendInvoiceNotification);
router.delete('/invoices/:id', authMiddleware_1.requireSuperAdmin, saasController_1.deleteInvoice);
// ==========================================
// RUTE PENGGUNA TERAUTENTIKASI (Untuk Warga / RT)
// ==========================================
// Get subscription untuk desa spesifik
router.get('/village-subscription/:villageId', saasController_1.getVillageSubscription);
router.get('/village/:villageId/subscription', saasController_1.getVillageSubscription);
// Get invoice untuk desa spesifik
router.get('/village/:villageId/invoices', saasController_1.getVillageInvoice);
router.post('/village/:villageId/invoices/order', saasController_1.orderPlan);
router.post('/invoices/:id/upload-proof', saasController_1.uploadPaymentProof);
router.post('/invoices/:id/cancel', saasController_1.cancelInvoice);
exports.default = router;
