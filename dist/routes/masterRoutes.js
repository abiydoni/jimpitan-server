"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const masterController_1 = require("../controllers/masterController");
const saasMiddleware_1 = require("../middlewares/saasMiddleware");
const authMiddleware_1 = require("../middlewares/authMiddleware");
const router = (0, express_1.Router)();
// Endpoint publik read-only (katalog menu & banner untuk kompatibilitas APK)
router.get('/menus', masterController_1.getMenus);
router.get('/slides', masterController_1.getSlides);
// Seluruh endpoint master lainnya WAJIB terautentikasi dengan Firebase Token
router.use(authMiddleware_1.verifyFirebaseToken);
router.use(saasMiddleware_1.checkSubscription);
// Activity Logs (Audit Trail) - Khusus Super Admin
router.get('/activity-logs', authMiddleware_1.requireSuperAdmin, masterController_1.getActivityLogs);
// Villages
router.get('/villages', masterController_1.getVillages);
router.get('/villages/:id', masterController_1.getVillageById);
router.post('/villages/register', masterController_1.registerVillage);
router.post('/villages', authMiddleware_1.requireSuperAdmin, masterController_1.createVillage);
router.post('/villages/:id/notify', authMiddleware_1.requireSuperAdmin, masterController_1.notifyVillageManual);
router.put('/villages/:id', masterController_1.updateVillage);
router.delete('/villages/:id', authMiddleware_1.requireSuperAdmin, masterController_1.deleteVillage);
// Users
router.get('/users', masterController_1.getUsers);
router.delete('/users/cleanup-incomplete', authMiddleware_1.requireSuperAdmin, masterController_1.cleanupIncompleteUsers);
router.get('/users/:uid', masterController_1.getUserById);
router.put('/users/:uid', masterController_1.updateUserStatus);
router.delete('/users/:uid', masterController_1.deleteUser);
router.post('/users/family', masterController_1.saveUserFamily);
router.post('/users/link-account', masterController_1.linkUserAccount);
router.post('/users/bulk-import', masterController_1.bulkImportUsers);
router.delete('/users/family/:familyId', masterController_1.deleteUserFamily);
router.post('/users/:uid/move-family', masterController_1.moveUserFamily);
router.put('/users/:uid/fcm-token', masterController_1.updateFcmToken);
router.delete('/users/:uid/fcm-token', masterController_1.removeFcmToken);
router.put('/users/:uid/online-status', masterController_1.updateOnlineStatus);
router.put('/users/:uid/roles', masterController_1.updateUserRoles);
// Menus (Edit/Hapus khusus Super Admin)
router.put('/menus/:id', authMiddleware_1.requireSuperAdmin, masterController_1.updateMenu);
router.delete('/menus/:id', authMiddleware_1.requireSuperAdmin, masterController_1.deleteMenu);
// Slides (Edit/Hapus wajib login)
router.post('/slides', masterController_1.createSlide);
router.put('/slides/:id', masterController_1.updateSlide);
router.delete('/slides/:id', masterController_1.deleteSlide);
exports.default = router;
