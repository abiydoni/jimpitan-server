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

export default router;
