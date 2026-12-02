import { Router } from 'express';
import { 
  getVillages, getVillageById, createVillage, updateVillage, deleteVillage, registerVillage,
  notifyVillageManual,
  getUsers, getUserById, updateUserStatus, deleteUserFamily, saveUserFamily, linkUserAccount,
  updateFcmToken, removeFcmToken, updateOnlineStatus, updateUserRoles,
  getMenus, updateMenu, deleteMenu,
  getSlides, createSlide, updateSlide, deleteSlide,
  bulkImportUsers, moveUserFamily, cleanupIncompleteUsers, deleteUser,
  getActivityLogs
} from '../controllers/masterController';
import { checkSubscription } from '../middlewares/saasMiddleware';
import { verifyFirebaseToken, requireSuperAdmin } from '../middlewares/authMiddleware';

const router = Router();

// Endpoint publik read-only (katalog menu & banner untuk kompatibilitas APK)
router.get('/menus', getMenus);
router.get('/slides', getSlides);

// Seluruh endpoint master lainnya WAJIB terautentikasi dengan Firebase Token
router.use(verifyFirebaseToken);
router.use(checkSubscription);

// Activity Logs (Audit Trail) - Khusus Super Admin
router.get('/activity-logs', requireSuperAdmin, getActivityLogs);

// Villages
router.get('/villages', getVillages);
router.get('/villages/:id', getVillageById);
router.post('/villages/register', registerVillage);
router.post('/villages', requireSuperAdmin, createVillage);
router.post('/villages/:id/notify', requireSuperAdmin, notifyVillageManual);
router.put('/villages/:id', updateVillage);
router.delete('/villages/:id', requireSuperAdmin, deleteVillage);

// Users
router.get('/users', getUsers);
router.delete('/users/cleanup-incomplete', requireSuperAdmin, cleanupIncompleteUsers);
router.get('/users/:uid', getUserById);
router.put('/users/:uid', updateUserStatus);
router.delete('/users/:uid', deleteUser);
router.post('/users/family', saveUserFamily);
router.post('/users/link-account', linkUserAccount);
router.post('/users/bulk-import', bulkImportUsers);
router.delete('/users/family/:familyId', deleteUserFamily);
router.post('/users/:uid/move-family', moveUserFamily);
router.put('/users/:uid/fcm-token', updateFcmToken);
router.delete('/users/:uid/fcm-token', removeFcmToken);
router.put('/users/:uid/online-status', updateOnlineStatus);
router.put('/users/:uid/roles', updateUserRoles);

// Menus (Edit/Hapus khusus Super Admin)
router.put('/menus/:id', requireSuperAdmin, updateMenu);
router.delete('/menus/:id', requireSuperAdmin, deleteMenu);

// Slides (Edit/Hapus wajib login)
router.post('/slides', createSlide);
router.put('/slides/:id', updateSlide);
router.delete('/slides/:id', deleteSlide);

export default router;
