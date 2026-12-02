import { Router } from 'express';
import { getSchedules, updateSchedule } from '../controllers/jadwalController';
import { verifyFirebaseToken } from '../middlewares/authMiddleware';

const router = Router();
router.use(verifyFirebaseToken);

// /api/jadwal/:villageId
router.get('/:villageId', getSchedules);

// /api/jadwal/:villageId/:nik
router.post('/:villageId/:nik', updateSchedule);

export default router;
