import { Router } from 'express';
import {
  getPlans, createPlan, updatePlan, deletePlan,
  getVillageSubscriptions, getVillageSubscription, assignSubscription, updateSubscription,
  getAllInvoices, approvePayment, rejectPayment, deleteInvoice, resendInvoiceNotification,
  getVillageInvoice, orderPlan, uploadPaymentProof, cancelInvoice,
  getSaasSettings, updateSaasSettings,
  previewExpiredSuspendedVillages, cleanupExpiredSuspendedVillages
} from '../controllers/saasController';
import { verifyFirebaseToken, requireSuperAdmin } from '../middlewares/authMiddleware';

const router = Router();

// Seluruh endpoint SaaS wajib login (Firebase Token)
router.use(verifyFirebaseToken);

// ==========================================
// RUTE SUPERADMIN (Manajemen SaaS)
// ==========================================

// Settings (GET diakses APK untuk rekening & pajak; PUT khusus Super Admin)
router.get('/settings', getSaasSettings);
router.put('/settings', requireSuperAdmin, updateSaasSettings);

// Plans (GET diakses APK untuk pilih paket; write khusus Super Admin)
router.get('/plans', getPlans);
router.post('/plans', requireSuperAdmin, createPlan);
router.put('/plans/:id', requireSuperAdmin, updatePlan);
router.delete('/plans/:id', requireSuperAdmin, deletePlan);

// Subscriptions (Khusus Super Admin)
router.get('/subscriptions', requireSuperAdmin, getVillageSubscriptions);
router.post('/subscriptions/assign', requireSuperAdmin, assignSubscription);
router.put('/subscriptions/:villageId', requireSuperAdmin, updateSubscription);
router.get('/cleanup-expired/preview', requireSuperAdmin, previewExpiredSuspendedVillages);
router.post('/cleanup-expired/execute', requireSuperAdmin, cleanupExpiredSuspendedVillages);

// Invoices (Khusus Super Admin)
router.get('/invoices', requireSuperAdmin, getAllInvoices);
router.post('/invoices/:id/approve', requireSuperAdmin, approvePayment);
router.post('/invoices/:id/reject', requireSuperAdmin, rejectPayment);
router.post('/invoices/:id/resend-notification', requireSuperAdmin, resendInvoiceNotification);
router.delete('/invoices/:id', requireSuperAdmin, deleteInvoice);

// ==========================================
// RUTE PENGGUNA TERAUTENTIKASI (Untuk Warga / RT)
// ==========================================

// Get subscription untuk desa spesifik
router.get('/village-subscription/:villageId', getVillageSubscription);
router.get('/village/:villageId/subscription', getVillageSubscription);

// Get invoice untuk desa spesifik
router.get('/village/:villageId/invoices', getVillageInvoice);
router.post('/village/:villageId/invoices/order', orderPlan);
router.post('/invoices/:id/upload-proof', uploadPaymentProof);
router.post('/invoices/:id/cancel', cancelInvoice);

export default router;
