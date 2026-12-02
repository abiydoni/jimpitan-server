import { Router } from 'express';
import { getStats, performAction } from '../controllers/monitorController';
import { verifyFirebaseToken, requireSuperAdmin } from '../middlewares/authMiddleware';

const router = Router();

router.get('/stats', getStats);
router.post('/action', verifyFirebaseToken, requireSuperAdmin, performAction);

export default router;
