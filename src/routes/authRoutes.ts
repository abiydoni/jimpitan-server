import { Router } from 'express';
import {
  registerUser,
  syncUser,
  updateProfile,
  checkVillageCode,
  getUsersByVillage,
  loginSync,
  claimAccount,
} from '../controllers/authController';
import {
  verifyFirebaseToken,
  requireSelf,
  requireSelfOrSuperAdmin,
  requireSuperAdmin,
  AuthRequest,
} from '../middlewares/authMiddleware';

const router = Router();

router.use(verifyFirebaseToken);

// Endpoint verifikasi token Super Admin (digunakan oleh jimpitan-backend PHP filter)
router.get('/verify-superadmin', requireSuperAdmin, (req, res) => {
  const fbUser = (req as AuthRequest).firebaseUser;
  res.json({
    success: true,
    isSuperAdmin: true,
    uid: fbUser?.uid || null,
    email: fbUser?.email || null,
  });
});

router.post('/register', requireSelf('uid'), registerUser);
router.get('/sync/:uid', requireSelf('uid'), syncUser);
router.post('/login-sync', requireSelf('uid'), loginSync);
router.post('/claim-account', requireSelf('uid'), claimAccount);
router.put('/profile/:uid', requireSelf('uid'), updateProfile);
router.get('/village/:code', checkVillageCode);
router.get('/users/:villageId', requireSelfOrSuperAdmin('uid'), getUsersByVillage);

export default router;
