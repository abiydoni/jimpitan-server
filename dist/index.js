"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
process.env.TZ = 'Asia/Jakarta'; // Paksa zona waktu server ke WIB (UTC+7)
const express_1 = __importDefault(require("express"));
const cors_1 = __importDefault(require("cors"));
const dotenv_1 = __importDefault(require("dotenv"));
const database_1 = require("./config/database");
const firebaseService_1 = require("./services/firebaseService");
const authRoutes_1 = __importDefault(require("./routes/authRoutes"));
const inventoryRoutes_1 = __importDefault(require("./routes/inventoryRoutes"));
const duesRoutes_1 = __importDefault(require("./routes/duesRoutes"));
const jadwalRoutes_1 = __importDefault(require("./routes/jadwalRoutes"));
const dashboardRoutes_1 = __importDefault(require("./routes/dashboardRoutes"));
const chatRoutes_1 = __importDefault(require("./routes/chatRoutes"));
const masterRoutes_1 = __importDefault(require("./routes/masterRoutes"));
const roleRoutes_1 = __importDefault(require("./routes/roleRoutes"));
const superadminRoutes_1 = __importDefault(require("./routes/superadminRoutes"));
const saasRoutes_1 = __importDefault(require("./routes/saasRoutes"));
const monitorRoutes_1 = __importDefault(require("./routes/monitorRoutes"));
const configRoutes_1 = __importDefault(require("./routes/configRoutes"));
const securityRoutes_1 = __importDefault(require("./routes/securityRoutes"));
const waRoutes_1 = __importDefault(require("./routes/waRoutes"));
const communityRoutes_1 = __importDefault(require("./routes/communityRoutes"));
const path_1 = __importDefault(require("path"));
const saasJobs_1 = require("./cron/saasJobs");
const startupLogs_1 = require("./utils/startupLogs");
const models_1 = require("./models");
const authMiddleware_1 = require("./middlewares/authMiddleware");
// Inisialisasi model-model agar di-load oleh Sequelize
require("./models");
dotenv_1.default.config();
const app = (0, express_1.default)();
const port = process.env.PORT || 3000;
app.use((0, cors_1.default)());
app.use(express_1.default.json({ limit: '50mb' })); // Supaya bisa baca request.body JSON ukuran besar (base64)
app.use(express_1.default.urlencoded({ limit: '50mb', extended: true }));
// Tampilan web statis sudah dipindah ke jimpitan-server
// Endpoint untuk melayani Halaman Server Control Panel
app.get('/', (req, res) => {
    res.sendFile(path_1.default.join(__dirname, '../src/views/monitor.html'));
});
// Melayani file statis dari folder uploads (untuk APK, dll)
app.use('/uploads', express_1.default.static(path_1.default.join(__dirname, '../uploads'), {
    setHeaders: (res, filePath) => {
        // Paksa browser/Android untuk mengunduh file APK, bukan mencoba membukanya di tab baru
        if (filePath.endsWith('.apk')) {
            res.setHeader('Content-Disposition', 'attachment');
        }
    }
}));
// Endpoint untuk melayani Halaman Kebijakan Privasi (Syarat mutlak Google Play)
app.get('/privacy', (req, res) => {
    res.sendFile(path_1.default.join(__dirname, '../src/views/privacy.html'));
});
// Endpoint untuk redirect Halaman Tutorial APK ke jimpitan-backend
app.get('/tutorial', (req, res) => {
    res.redirect('https://jimpitan-backend.appsbee.my.id/tutorial');
});
app.get('/panduan', (req, res) => {
    res.redirect('https://jimpitan-backend.appsbee.my.id/tutorial');
});
// ==========================================
// REQUEST LOGGER
// ==========================================
app.use((req, res, next) => {
    console.log(`[${new Date().toISOString()}] ${req.method} ${req.url}`);
    next();
});
// ==========================================
// DAFTAR ROUTES (ENDPOINTS)
// ==========================================
app.use('/api/auth', authRoutes_1.default);
app.use('/api/inventory', inventoryRoutes_1.default);
app.use('/api/dues', duesRoutes_1.default);
app.use('/api/jadwal', jadwalRoutes_1.default);
app.use('/api/dashboard', dashboardRoutes_1.default);
app.use('/api/chat', chatRoutes_1.default);
app.use('/api/master', masterRoutes_1.default);
app.use('/api/roles', roleRoutes_1.default);
app.use('/api/superadmin', superadminRoutes_1.default);
app.use('/api/config', configRoutes_1.default);
app.use('/api/saas', saasRoutes_1.default);
app.use('/api/server', monitorRoutes_1.default);
app.use('/api/security', securityRoutes_1.default);
app.use('/api/wa', waRoutes_1.default);
app.use('/api/community', communityRoutes_1.default);
// Endpoint sederhana untuk testing (Sekarang dilayani oleh public/index.html)
// app.get('/', (req, res) => {
//   res.send('API Jimpitan Backend berjalan normal.');
// });
// Endpoint untuk menguji FCM Sync (Khusus Super Admin)
app.get('/test-fcm/:villageId', authMiddleware_1.verifyFirebaseToken, authMiddleware_1.requireSuperAdmin, async (req, res) => {
    const villageId = String(req.params.villageId || '');
    try {
        await (0, firebaseService_1.sendSyncNotification)(villageId, 'TEST_SYNC');
        res.json({ success: true, message: `Pesan FCM berhasil dikirim ke villageId: ${villageId}` });
    }
    catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});
app.listen(port, async () => {
    (0, startupLogs_1.addStartupLog)(`🚀 Server berjalan di http://localhost:${port}`);
    // Connect ke database MySQL saat server dinyalakan
    await (0, database_1.connectDB)();
    // Pastikan data SUPER_ADMIN selalu sinkron antara tabel users dan roles
    await ensureSuperAdmin();
    // Pastikan menu Fase 1 (Pengumuman RT & Kontak Darurat) terdaftar di tabel menus & default permission desa
    await ensurePhase1Menus();
    // Jalankan Cron Jobs untuk SaaS
    (0, saasJobs_1.initSaasCronJobs)();
});
async function ensurePhase1Menus() {
    const phase1Menus = [
        {
            id: 'announcements',
            label: 'Pengumuman RT',
            icon: 'campaign',
            order: 4,
            position: 'grid',
            isCore: false,
            isActive: true,
            description: 'Pengumuman resmi dan agenda kegiatan RT/RW',
        },
        {
            id: 'emergency',
            label: 'Kontak Darurat',
            icon: 'health_and_safety',
            order: 5,
            position: 'grid',
            isCore: false,
            isActive: true,
            description: 'Daftar nomor penting lingkungan dan tombol lapor darurat',
        },
        {
            id: 'citizen_services',
            label: 'Layanan Warga',
            icon: 'assignment',
            order: 6,
            position: 'grid',
            isCore: false,
            isActive: true,
            description: 'Lapor warga (pengaduan/aspirasi) dan pengajuan surat pengantar RT online',
        },
    ];
    try {
        for (const m of phase1Menus) {
            await models_1.Menu.findOrCreate({
                where: { id: m.id },
                defaults: m,
            });
        }
        // Backfill permission default untuk desa lama yang belum memiliki kunci menu baru di config.menuPermissions
        const villages = await models_1.Village.findAll();
        for (const v of villages) {
            const rawCfg = v.getDataValue('config');
            const cfg = rawCfg && typeof rawCfg === 'object' ? JSON.parse(JSON.stringify(rawCfg)) : {};
            const mp = cfg.menuPermissions && typeof cfg.menuPermissions === 'object' ? cfg.menuPermissions : {};
            let changed = false;
            for (const m of phase1Menus) {
                if (!mp[m.id]) {
                    mp[m.id] = {
                        SUPER_ADMIN: { view: true, create: true, edit: true, delete: true },
                        ADMIN_DESA: { view: true, create: true, edit: true, delete: true },
                        WARGA: { view: true, create: false, edit: false, delete: false },
                    };
                    changed = true;
                }
            }
            if (changed) {
                cfg.menuPermissions = mp;
                await v.update({ config: cfg });
            }
        }
        (0, startupLogs_1.addStartupLog)('✅ Menu Fase 1 (Pengumuman RT & Kontak Darurat) siap digunakan.');
    }
    catch (error) {
        (0, startupLogs_1.addStartupLog)(`⚠️ Gagal inisialisasi menu Fase 1: ${error.message}`);
        console.error('ensurePhase1Menus error:', error);
    }
}
/**
 * Memastikan data Super Admin resmi (appsbeem@gmail.com) ada dan sinkron
 * di tabel users dan roles. Dipanggil setiap kali server start.
 */
async function ensureSuperAdmin() {
    const SUPER_ADMIN_EMAIL = 'appsbeem@gmail.com';
    try {
        // 1. Cari user Super Admin berdasarkan email resmi
        const superadmin = await models_1.User.findOne({ where: { email: SUPER_ADMIN_EMAIL } });
        if (!superadmin) {
            // Belum login sama sekali — user akan otomatis terdaftar saat pertama login via Firebase Auth
            (0, startupLogs_1.addStartupLog)(`⚠️ Super Admin (${SUPER_ADMIN_EMAIL}) belum ada di tabel users. Akan dibuat saat login pertama.`);
            return;
        }
        const adminUid = superadmin.getDataValue('uid');
        (0, startupLogs_1.addStartupLog)(`✅ Super Admin ditemukan: uid=${adminUid}, email=${SUPER_ADMIN_EMAIL}`);
        // 2. Pastikan status ACTIVE
        if (superadmin.getDataValue('status') !== 'ACTIVE') {
            await superadmin.update({ status: 'ACTIVE' });
            (0, startupLogs_1.addStartupLog)(`🔄 Status Super Admin diperbarui ke ACTIVE`);
        }
        // 3. Pastikan role SUPER_ADMIN ada untuk uid ini
        const [, roleCreated] = await models_1.Role.findOrCreate({
            where: { userId: adminUid, name: 'SUPER_ADMIN' },
            defaults: {
                id: `role_superadmin_${adminUid}`,
                name: 'SUPER_ADMIN',
                userId: adminUid,
                villageId: null,
            }
        });
        if (roleCreated) {
            (0, startupLogs_1.addStartupLog)(`✅ Role SUPER_ADMIN dibuat untuk uid=${adminUid}`);
        }
        else {
            (0, startupLogs_1.addStartupLog)(`✅ Role SUPER_ADMIN sudah ada untuk uid=${adminUid}`);
        }
        // 4. Bersihkan entri dummy lama jika masih ada
        const dummyDeleted = await models_1.User.destroy({ where: { uid: 'SUPER_ADMIN' } });
        if (dummyDeleted > 0) {
            (0, startupLogs_1.addStartupLog)(`🧹 Entri dummy uid='SUPER_ADMIN' dihapus dari tabel users`);
            await models_1.Role.destroy({ where: { userId: 'SUPER_ADMIN' } });
            (0, startupLogs_1.addStartupLog)(`🧹 Role dummy uid='SUPER_ADMIN' dihapus dari tabel roles`);
        }
    }
    catch (error) {
        (0, startupLogs_1.addStartupLog)(`⚠️ Gagal sinkronisasi Super Admin: ${error.message}`);
        console.error('ensureSuperAdmin error:', error);
    }
}
