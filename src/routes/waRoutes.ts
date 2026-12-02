import { Router } from 'express';
import { 
  getRecipients, 
  getSettings, 
  updateSettings, 
  testSend, 
  sendBlast, 
  getBlastHistory, 
  deleteBlastHistory 
} from '../controllers/waController';
import { verifyFirebaseToken, requireSuperAdmin } from '../middlewares/authMiddleware';

const router = Router();
router.use(verifyFirebaseToken);
router.use(requireSuperAdmin);

// Daftar Penerima KK
router.get('/recipients', getRecipients);

// Konfigurasi Gateway & Template
router.get('/settings', getSettings);
router.put('/settings', updateSettings);

// Uji coba kirim pesan
router.post('/test', testSend);

// Eksekusi Blasting Massal
router.post('/blast', sendBlast);

// Riwayat Pengiriman
router.get('/history', getBlastHistory);
router.delete('/history/:id', deleteBlastHistory);

export default router;
