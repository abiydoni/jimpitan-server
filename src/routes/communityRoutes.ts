import { Router } from 'express';
import {
  getAnnouncements,
  createAnnouncement,
  updateAnnouncement,
  deleteAnnouncement,
  getEmergencyContacts,
  createEmergencyContact,
  updateEmergencyContact,
  deleteEmergencyContact,
  sendEmergencyAlert,
  getCitizenReports,
  createCitizenReport,
  updateCitizenReportStatus,
  deleteCitizenReport,
  getLetterRequests,
  createLetterRequest,
  updateLetterRequestStatus,
  deleteLetterRequest,
  getScheduleSwaps,
  createScheduleSwap,
  updateScheduleSwapStatus,
  deleteScheduleSwap,
} from '../controllers/communityController';
import { verifyFirebaseToken } from '../middlewares/authMiddleware';
import { checkSubscription } from '../middlewares/saasMiddleware';

const router = Router();
router.use(verifyFirebaseToken);
router.use(checkSubscription);

// Pengumuman & Agenda RT
router.get('/:villageId/announcements', getAnnouncements);
router.post('/:villageId/announcements', createAnnouncement);
router.put('/announcements/:id', updateAnnouncement);
router.delete('/announcements/:id', deleteAnnouncement);

// Kontak Penting & Darurat RT
router.get('/:villageId/emergency-contacts', getEmergencyContacts);
router.post('/:villageId/emergency-contacts', createEmergencyContact);
router.put('/emergency-contacts/:id', updateEmergencyContact);
router.delete('/emergency-contacts/:id', deleteEmergencyContact);

// Tombol Lapor Darurat
router.post('/:villageId/emergency-alert', sendEmergencyAlert);

// Lapor Warga / Pengaduan & Aspirasi Lingkungan
router.get('/:villageId/reports', getCitizenReports);
router.post('/:villageId/reports', createCitizenReport);
router.put('/reports/:id/status', updateCitizenReportStatus);
router.delete('/reports/:id', deleteCitizenReport);

// Pengajuan Surat Pengantar RT Online
router.get('/:villageId/letters', getLetterRequests);
router.post('/:villageId/letters', createLetterRequest);
router.put('/letters/:id/status', updateLetterRequestStatus);
router.delete('/letters/:id', deleteLetterRequest);

// Izin / Tukar Jadwal Ronda
router.get('/:villageId/schedule-swaps', getScheduleSwaps);
router.post('/:villageId/schedule-swaps', createScheduleSwap);
router.put('/schedule-swaps/:id/status', updateScheduleSwapStatus);
router.delete('/schedule-swaps/:id', deleteScheduleSwap);

export default router;
