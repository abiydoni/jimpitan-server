import { Router } from 'express';
import { getRoles, saveRoles } from '../controllers/roleController';
import { verifyFirebaseToken } from '../middlewares/authMiddleware';

const router = Router();
router.use(verifyFirebaseToken);

router.get('/:villageId', getRoles);
router.post('/:villageId', saveRoles);

export default router;
