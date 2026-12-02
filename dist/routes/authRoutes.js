"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const authController_1 = require("../controllers/authController");
const authMiddleware_1 = require("../middlewares/authMiddleware");
const router = (0, express_1.Router)();
router.use(authMiddleware_1.verifyFirebaseToken);
// Endpoint verifikasi token Super Admin (digunakan oleh jimpitan-backend PHP filter)
router.get('/verify-superadmin', authMiddleware_1.requireSuperAdmin, (req, res) => {
    const fbUser = req.firebaseUser;
    res.json({
        success: true,
        isSuperAdmin: true,
        uid: fbUser?.uid || null,
        email: fbUser?.email || null,
    });
});
router.post('/register', (0, authMiddleware_1.requireSelf)('uid'), authController_1.registerUser);
router.get('/sync/:uid', (0, authMiddleware_1.requireSelf)('uid'), authController_1.syncUser);
router.post('/login-sync', (0, authMiddleware_1.requireSelf)('uid'), authController_1.loginSync);
router.post('/claim-account', (0, authMiddleware_1.requireSelf)('uid'), authController_1.claimAccount);
router.put('/profile/:uid', (0, authMiddleware_1.requireSelf)('uid'), authController_1.updateProfile);
router.get('/village/:code', authController_1.checkVillageCode);
router.get('/users/:villageId', (0, authMiddleware_1.requireSelfOrSuperAdmin)('uid'), authController_1.getUsersByVillage);
exports.default = router;
