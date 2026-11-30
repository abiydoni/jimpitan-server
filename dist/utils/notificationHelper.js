"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.notifySaasInvoiceReminder = exports.notifySaasPaymentVerified = exports.notifySaasPaymentSubmitted = exports.notifyAdminPusatNewVillage = void 0;
const models_1 = require("../models");
const firebaseService_1 = require("../services/firebaseService");
const uuid_1 = require("uuid");
const sequelize_1 = require("sequelize");
/**
 * Mengirim 2 pesan notifikasi pendaftaran desa baru:
 * 1. Super Admin menerima pesan dari SYSTEM (Sistem Registrasi) via personal chat.
 * 2. Admin Desa Baru menerima pesan sambutan & panduan dari SUPER ADMIN (Appsbee Support) via personal chat.
 */
const notifyAdminPusatNewVillage = async (data) => {
    try {
        // 1. Pastikan akun SYSTEM_BOT ada di database untuk identitas pengirim sistem
        await models_1.User.findOrCreate({
            where: { uid: 'SYSTEM_BOT' },
            defaults: {
                uid: 'SYSTEM_BOT',
                name: 'Sistem Registrasi',
                foto: 'https://cdn-icons-png.flaticon.com/512/4712/4712109.png',
                photoUrl: 'https://cdn-icons-png.flaticon.com/512/4712/4712109.png',
                status: 'ACTIVE'
            }
        });
        const now = new Date();
        const dateFormatted = now.toLocaleDateString('id-ID', {
            day: 'numeric',
            month: 'short',
            year: 'numeric'
        });
        const timeFormatted = now.toLocaleTimeString('id-ID', {
            hour: '2-digit',
            minute: '2-digit'
        });
        // 2. Cari akun Super Admin resmi (Appsbee)
        const { superadmin, appsbeeUid } = await resolveSuperAdminAccount();
        // 3. Cari pendaftar / admin desa baru (registrantUid atau admin desa terkait)
        let targetRegistrantUid = data.registrantUid;
        if (!targetRegistrantUid) {
            const adminRole = await models_1.Role.findOne({
                where: {
                    villageId: data.villageId,
                    name: 'ADMIN_DESA',
                    userId: { [sequelize_1.Op.ne]: null }
                }
            });
            if (adminRole && adminRole.getDataValue('userId')) {
                targetRegistrantUid = adminRole.getDataValue('userId');
            }
        }
        // =========================================================================
        // PESAN 1: Super Admin Menerima Pesan dari SYSTEM (Sistem Registrasi)
        // =========================================================================
        const adminLines = [
            '🏛️ *PENDAFTARAN DESA BARU*',
            '',
            'Telah terdaftar desa baru di sistem Jimpitan:',
            `• *Nama Desa*: ${data.villageName}`,
            `• *Kode Unik*: ${data.uniqueCode || '-'}`,
            `• *Alamat*: ${data.address || '-'}`,
            `• *Pendaftar*: ${data.registrantName || 'Admin Desa'}`,
            `• *No. HP/WA*: ${data.registrantPhone || '-'}`,
            ...(data.registrantEmail ? [`• *Email*: ${data.registrantEmail}`] : []),
            `• *Waktu*: ${dateFormatted}, ${timeFormatted} WIB`,
            '',
            'Data registrasi telah berhasil disimpan dan siap dikelola.'
        ];
        const adminMessageText = adminLines.join('\n');
        await dispatchToAdminRecipients({
            superadmin,
            appsbeeUid,
            eventVillageId: data.villageId,
            senderName: 'Sistem Registrasi',
            message: adminMessageText,
            pushBody: `Pendaftaran Desa Baru: ${data.villageName} (${data.uniqueCode || '-'})`,
            excludeUids: targetRegistrantUid ? [targetRegistrantUid] : []
        });
        console.log(`✅ [Pesan 1/2] Super Admin & penerima notifikasi pusat menerima notifikasi pendaftaran.`);
        // =========================================================================
        // PESAN 2: Admin Desa Baru Menerima Pesan Sambutan dari SUPER ADMIN (Appsbee Support)
        // =========================================================================
        if (targetRegistrantUid) {
            const registrantUser = await models_1.User.findByPk(targetRegistrantUid);
            const recipientName = data.registrantName || registrantUser?.getDataValue('name') || 'Admin Desa';
            const welcomeLines = [
                '🎉 *SELAMAT DATANG DI JIMPITAN!*',
                '',
                `Halo *${recipientName}*,`,
                'Selamat! Pendaftaran desa Anda telah berhasil diproses dan kini sudah aktif di sistem Jimpitan.',
                '',
                `🏛️ *Nama Desa*: ${data.villageName}`,
                `🔑 *Kode Unik Desa*: *${data.uniqueCode || '-'}*`,
                `📍 *Alamat*: ${data.address || '-'}`,
                '⭐ *Status Layanan*: Aktif (Free Trial 1 Bulan)',
                '',
                '*Langkah Selanjutnya:*',
                `1. Bagikan *Kode Unik Desa* (*${data.uniqueCode || '-'}*) kepada para pengurus RT/RW dan warga agar dapat bergabung di aplikasi.`,
                '2. Atur tarif jimpitan, jadwal ronda, dan nomor rekening penampung di menu Pengaturan.',
                '3. Tambahkan atau kelola data kartu keluarga (KK) serta warga desa Anda.',
                '',
                'Jika Anda memiliki pertanyaan atau membutuhkan bantuan teknis, Anda dapat langsung membalas pesan ini untuk terhubung dengan tim Appsbee Support.',
                '',
                'Salam hangat,',
                '*Tim Appsbee Support*'
            ];
            const welcomeMessageText = welcomeLines.join('\n');
            const adminDesaRoomId = `PERSONAL_${[appsbeeUid, targetRegistrantUid].sort().join('_')}`;
            await models_1.ChatMessage.create({
                id: `msg_${(0, uuid_1.v4)()}`,
                villageId: data.villageId,
                senderUid: appsbeeUid,
                senderName: 'Appsbee Support',
                receiverUid: targetRegistrantUid,
                roomId: adminDesaRoomId,
                message: welcomeMessageText,
                isRead: false,
                isDeleted: false,
                isEdited: false,
                isForwarded: false
            });
            // Push notifikasi FCM ke HP pendaftar / admin desa baru (dari Super Admin)
            try {
                const registrantToken = registrantUser?.getDataValue('fcmToken');
                if (registrantToken) {
                    await (0, firebaseService_1.sendChatNotification)(registrantToken, 'Appsbee Support', `Selamat! Pendaftaran desa "${data.villageName}" berhasil. Kode Unik: ${data.uniqueCode || '-'}.`, appsbeeUid, data.villageId, adminDesaRoomId);
                }
            }
            catch (fcmRegErr) {
                console.warn('Gagal mengirim FCM sambutan ke pendaftar desa baru:', fcmRegErr);
            }
            console.log(`✅ [Pesan 2/2] Admin desa baru [${recipientName} (${targetRegistrantUid})] menerima pesan dari Super Admin [${adminDesaRoomId}].`);
        }
        else {
            console.log(`ℹ️ [Pesan 2/2] UID pendaftar tidak tersedia, pesan sambutan ke admin desa baru dilewati.`);
        }
    }
    catch (error) {
        console.error('❌ [Notification] Gagal memproses notifikasi registrasi desa:', error);
    }
};
exports.notifyAdminPusatNewVillage = notifyAdminPusatNewVillage;
const formatRupiahId = (amount) => {
    const num = Number(amount) || 0;
    return 'Rp ' + Math.round(num).toLocaleString('id-ID');
};
const formatDurationId = (months) => {
    const m = Number(months) || 1;
    if (m >= 12 && m % 12 === 0)
        return `${m / 12} Tahun`;
    return `${m} Bulan`;
};
const formatDateId = (dateVal) => {
    if (!dateVal)
        return '-';
    const d = new Date(dateVal);
    if (isNaN(d.getTime()))
        return '-';
    return d.toLocaleDateString('id-ID', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: 'Asia/Jakarta'
    });
};
const formatDateTimeWib = (dateVal = new Date()) => {
    const datePart = dateVal.toLocaleDateString('id-ID', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: 'Asia/Jakarta'
    });
    const timePart = dateVal.toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Asia/Jakarta'
    });
    return `${datePart}, ${timePart} WIB`;
};
const ensureSystemBotUser = async () => {
    await models_1.User.findOrCreate({
        where: { uid: 'SYSTEM_BOT' },
        defaults: {
            uid: 'SYSTEM_BOT',
            name: 'Sistem Registrasi',
            foto: 'https://cdn-icons-png.flaticon.com/512/4712/4712109.png',
            photoUrl: 'https://cdn-icons-png.flaticon.com/512/4712/4712109.png',
            status: 'ACTIVE'
        }
    });
};
const resolveSuperAdminAccount = async () => {
    const superAdminEmail = process.env.SUPERADMIN_EMAIL || 'appsbeem@gmail.com';
    let superadmin = await models_1.User.findOne({ where: { email: superAdminEmail } });
    if (!superadmin) {
        const superAdminRole = await models_1.Role.findOne({
            where: { name: 'SUPER_ADMIN', userId: { [sequelize_1.Op.ne]: null } }
        });
        if (superAdminRole && superAdminRole.getDataValue('userId')) {
            superadmin = await models_1.User.findByPk(superAdminRole.getDataValue('userId'));
        }
    }
    if (!superadmin) {
        superadmin = await models_1.User.findByPk('SUPER_ADMIN');
    }
    const appsbeeUid = superadmin ? superadmin.getDataValue('uid') : 'SUPER_ADMIN';
    return { superadmin, appsbeeUid };
};
/**
 * Mengambil daftar pengguna tambahan yang diaktifkan di Pengaturan -> Akses Super Admin & Notifikasi
 * (disimpan pada system_settings key 'ADMIN_NOTIFICATION_UIDS' sebagai JSON array UID).
 */
const getExtraAdminNotifUsers = async (appsbeeUid) => {
    try {
        const setting = await models_1.SystemSetting.findByPk('ADMIN_NOTIFICATION_UIDS');
        const rawVal = setting?.getDataValue('value');
        if (!rawVal)
            return [];
        let uids = [];
        try {
            const parsed = JSON.parse(rawVal);
            if (Array.isArray(parsed)) {
                uids = parsed.map(x => String(x).trim()).filter(Boolean);
            }
        }
        catch {
            uids = String(rawVal).split(',').map(x => x.trim()).filter(Boolean);
        }
        const filtered = Array.from(new Set(uids)).filter(u => u && u !== appsbeeUid && u !== 'SYSTEM_BOT');
        if (filtered.length === 0)
            return [];
        return await models_1.User.findAll({ where: { uid: filtered } });
    }
    catch (e) {
        console.warn('Gagal membaca ADMIN_NOTIFICATION_UIDS:', e);
        return [];
    }
};
/**
 * Mengirim notifikasi admin pusat ke:
 * 1. Super Admin utama (appsbeeUid) via chat SYSTEM_BOT + FCM.
 * 2. Seluruh user penerima notifikasi pusat tambahan (termasuk akun warga) via chat Appsbee Support + FCM,
 *    agar langsung tampil di halaman Chat aplikasi warga tanpa perlu pindah akun.
 */
const dispatchToAdminRecipients = async (params) => {
    const { superadmin, appsbeeUid, eventVillageId, senderName, message, pushBody, excludeUids = [] } = params;
    const excludeSet = new Set(excludeUids.filter(Boolean));
    let totalSent = 0;
    // 1. Kirim ke Super Admin utama via SYSTEM_BOT
    const systemRoomId = `PERSONAL_${[appsbeeUid, 'SYSTEM_BOT'].sort().join('_')}`;
    await models_1.ChatMessage.create({
        id: `msg_${(0, uuid_1.v4)()}`,
        villageId: eventVillageId,
        senderUid: 'SYSTEM_BOT',
        senderName,
        receiverUid: appsbeeUid,
        roomId: systemRoomId,
        message,
        isRead: false,
        isDeleted: false,
        isEdited: false,
        isForwarded: false
    });
    totalSent++;
    try {
        const adminToken = superadmin?.getDataValue('fcmToken');
        if (adminToken) {
            await (0, firebaseService_1.sendChatNotification)(adminToken, senderName, pushBody, 'SYSTEM_BOT', eventVillageId, systemRoomId);
        }
    }
    catch (fcmErr) {
        console.warn('Gagal mengirim FCM ke Super Admin utama:', fcmErr);
    }
    // 2. Kirim ke seluruh penerima notifikasi pusat tambahan (termasuk akun warga)
    const extraUsers = await getExtraAdminNotifUsers(appsbeeUid);
    for (const extraUser of extraUsers) {
        const extraUid = extraUser.getDataValue('uid');
        if (!extraUid || excludeSet.has(extraUid))
            continue;
        const extraRoomId = `PERSONAL_${[appsbeeUid, extraUid].sort().join('_')}`;
        const targetVillageId = extraUser.getDataValue('villageId') || eventVillageId;
        try {
            await models_1.ChatMessage.create({
                id: `msg_${(0, uuid_1.v4)()}`,
                villageId: targetVillageId,
                senderUid: appsbeeUid,
                senderName: 'Appsbee Support',
                receiverUid: extraUid,
                roomId: extraRoomId,
                message,
                isRead: false,
                isDeleted: false,
                isEdited: false,
                isForwarded: false
            });
            totalSent++;
            const extraToken = extraUser.getDataValue('fcmToken');
            if (extraToken) {
                await (0, firebaseService_1.sendChatNotification)(extraToken, `${senderName} (Pusat)`, pushBody, appsbeeUid, targetVillageId, extraRoomId);
            }
        }
        catch (extraErr) {
            console.warn(`Gagal mengirim notifikasi pusat ke user tambahan ${extraUid}:`, extraErr);
        }
    }
    return totalSent;
};
const resolveVillagePaymentRecipients = async (villageId, invoiceId, appsbeeUid, extraUid) => {
    const targetUids = new Set();
    if (extraUid && extraUid !== appsbeeUid && extraUid !== 'SYSTEM_BOT') {
        targetUids.add(extraUid);
    }
    // 1. Semua ADMIN_DESA di desa terkait
    const adminRoles = await models_1.Role.findAll({
        where: {
            villageId,
            name: 'ADMIN_DESA',
            userId: { [sequelize_1.Op.ne]: null }
        }
    });
    for (const r of adminRoles) {
        const uid = r.getDataValue('userId');
        if (uid && uid !== appsbeeUid && uid !== 'SYSTEM_BOT') {
            targetUids.add(uid);
        }
    }
    // 2. Pengirim bukti sebelumnya yang sudah menerima notifikasi untuk invoice ini
    try {
        const priorMsgs = await models_1.ChatMessage.findAll({
            where: {
                villageId,
                senderUid: appsbeeUid,
                message: { [sequelize_1.Op.like]: `%*ID Tagihan*: #${invoiceId}%` }
            },
            attributes: ['receiverUid']
        });
        for (const pm of priorMsgs) {
            const rUid = pm.getDataValue('receiverUid');
            if (rUid && rUid !== appsbeeUid && rUid !== 'SYSTEM_BOT') {
                targetUids.add(rUid);
            }
        }
    }
    catch (e) {
        // abaikan jika query gagal
    }
    let users = [];
    if (targetUids.size > 0) {
        users = await models_1.User.findAll({
            where: { uid: Array.from(targetUids) }
        });
    }
    // 3. Fallback: user aktif pertama di desa jika belum ada ADMIN_DESA
    if (users.length === 0) {
        const fallbackUser = await models_1.User.findOne({
            where: {
                villageId,
                status: 'ACTIVE',
                uid: { [sequelize_1.Op.notIn]: [appsbeeUid, 'SYSTEM_BOT'] }
            },
            order: [['createdAt', 'ASC']]
        });
        if (fallbackUser) {
            users = [fallbackUser];
        }
    }
    return users;
};
/**
 * Notifikasi saat user mengunggah bukti transfer pembayaran langganan (PENDING_VERIFICATION).
 * 1. Kirim chat + FCM ke Super Admin (dari SYSTEM_BOT).
 * 2. Kirim chat + FCM ke User / Admin Desa (dari Appsbee Support).
 */
const notifySaasPaymentSubmitted = async (data) => {
    const result = { adminNotified: false, userNotifiedCount: 0, recipientNames: [] };
    try {
        await ensureSystemBotUser();
        const { superadmin, appsbeeUid } = await resolveSuperAdminAccount();
        let payerName = data.payerName || '';
        if (!payerName && data.payerUid) {
            const payerUser = await models_1.User.findByPk(data.payerUid);
            payerName = payerUser?.getDataValue('name') || '';
        }
        const planLabel = data.planName
            ? `${data.planName} (${formatDurationId(data.durationMonths)})`
            : formatDurationId(data.durationMonths);
        const totalFormatted = formatRupiahId(data.totalAmount);
        const timeFormatted = formatDateTimeWib();
        const resendPrefix = data.isResend ? ' _(Kirim Ulang)_' : '';
        // 1. Kirim ke Super Admin & penerima notifikasi pusat tambahan
        const adminMsg = [
            `💳 *PEMBAYARAN LANGGANAN MASUK*${resendPrefix}`,
            '',
            'Ada bukti transfer langganan yang menunggu verifikasi:',
            `• *ID Tagihan*: #${data.invoiceId}`,
            `• *Desa*: ${data.villageName}`,
            `• *Paket*: ${planLabel}`,
            `• *Total Bayar*: ${totalFormatted}`,
            ...(payerName ? [`• *Pengirim*: ${payerName}`] : []),
            `• *Waktu*: ${timeFormatted}`,
            '',
            'Silakan buka menu *SaaS & Kendali APK → Tagihan* untuk memeriksa bukti transfer dan melakukan verifikasi.'
        ].join('\n');
        await dispatchToAdminRecipients({
            superadmin,
            appsbeeUid,
            eventVillageId: data.villageId,
            senderName: 'Sistem Pembayaran',
            message: adminMsg,
            pushBody: `Pembayaran Masuk #${data.invoiceId} - ${data.villageName} (${totalFormatted})`
        });
        result.adminNotified = true;
        // 2. Kirim ke User / Admin Desa
        const recipients = await resolveVillagePaymentRecipients(data.villageId, data.invoiceId, appsbeeUid, data.payerUid);
        for (const user of recipients) {
            const targetUid = user.getDataValue('uid');
            const targetName = user.getDataValue('name') || 'Admin Desa';
            const userRoomId = `PERSONAL_${[appsbeeUid, targetUid].sort().join('_')}`;
            const userMsg = [
                `⏳ *BUKTI PEMBAYARAN DITERIMA*${resendPrefix}`,
                '',
                `Halo *${targetName}*,`,
                'Terima kasih! Bukti transfer pembayaran langganan Anda telah kami terima dan sedang dalam proses verifikasi oleh Admin Pusat.',
                '',
                `• *ID Tagihan*: #${data.invoiceId}`,
                `• *Desa*: ${data.villageName}`,
                `• *Paket*: ${planLabel}`,
                `• *Total Bayar*: ${totalFormatted}`,
                '• *Status*: Menunggu Verifikasi',
                `• *Waktu*: ${timeFormatted}`,
                '',
                'Anda akan menerima notifikasi otomatis kembali setelah verifikasi selesai. Balas pesan ini jika membutuhkan bantuan.',
                '',
                'Salam hangat,',
                '*Tim Appsbee Support*'
            ].join('\n');
            await models_1.ChatMessage.create({
                id: `msg_${(0, uuid_1.v4)()}`,
                villageId: data.villageId,
                senderUid: appsbeeUid,
                senderName: 'Appsbee Support',
                receiverUid: targetUid,
                roomId: userRoomId,
                message: userMsg,
                isRead: false,
                isDeleted: false,
                isEdited: false,
                isForwarded: false
            });
            result.userNotifiedCount++;
            result.recipientNames.push(targetName);
            try {
                const userToken = user.getDataValue('fcmToken');
                if (userToken) {
                    await (0, firebaseService_1.sendChatNotification)(userToken, 'Appsbee Support', `Bukti pembayaran #${data.invoiceId} (${totalFormatted}) telah diterima & menunggu verifikasi.`, appsbeeUid, data.villageId, userRoomId);
                }
            }
            catch (fcmErr) {
                console.warn(`Gagal mengirim FCM penerimaan bukti ke ${targetUid}:`, fcmErr);
            }
        }
        console.log(`✅ [SaaS Notif] Pembayaran masuk #${data.invoiceId} dikirim ke Admin & ${result.userNotifiedCount} pengurus desa.`);
    }
    catch (error) {
        console.error('❌ [SaaS Notif] Gagal mengirim notifikasi pembayaran masuk:', error);
    }
    return result;
};
exports.notifySaasPaymentSubmitted = notifySaasPaymentSubmitted;
/**
 * Notifikasi saat pembayaran langganan diverifikasi (APPROVED / REJECTED).
 * 1. Kirim chat + FCM ke User / Admin Desa (dari Appsbee Support).
 * 2. Kirim chat + FCM konfirmasi ke Super Admin (dari SYSTEM_BOT).
 */
const notifySaasPaymentVerified = async (data, action) => {
    const result = { adminNotified: false, userNotifiedCount: 0, recipientNames: [] };
    try {
        await ensureSystemBotUser();
        const { superadmin, appsbeeUid } = await resolveSuperAdminAccount();
        const planLabel = data.planName
            ? `${data.planName} (${formatDurationId(data.durationMonths)})`
            : formatDurationId(data.durationMonths);
        const totalFormatted = formatRupiahId(data.totalAmount);
        const endDateFormatted = formatDateId(data.newEndDate);
        const timeFormatted = formatDateTimeWib();
        const resendPrefix = data.isResend ? ' _(Kirim Ulang)_' : '';
        const isApproved = action === 'APPROVED';
        // 1. Kirim ke User / Admin Desa
        const recipients = await resolveVillagePaymentRecipients(data.villageId, data.invoiceId, appsbeeUid, data.payerUid);
        for (const user of recipients) {
            const targetUid = user.getDataValue('uid');
            const targetName = user.getDataValue('name') || 'Admin Desa';
            const userRoomId = `PERSONAL_${[appsbeeUid, targetUid].sort().join('_')}`;
            const userMsg = isApproved
                ? [
                    `✅ *PEMBAYARAN LANGGANAN DISETUJUI (LUNAS)*${resendPrefix}`,
                    '',
                    `Halo *${targetName}*,`,
                    'Kabar baik! Pembayaran langganan Anda telah diverifikasi dan dinyatakan *LUNAS*. Masa aktif layanan desa Anda telah diperpanjang.',
                    '',
                    `• *ID Tagihan*: #${data.invoiceId}`,
                    `• *Desa*: ${data.villageName}`,
                    `• *Paket*: ${planLabel}`,
                    `• *Total Bayar*: ${totalFormatted}`,
                    '• *Status*: LUNAS (Aktif)',
                    ...(data.newEndDate ? [`• *Berlaku Sampai*: ${endDateFormatted}`] : []),
                    `• *Waktu Verifikasi*: ${timeFormatted}`,
                    '',
                    'Terima kasih telah menggunakan layanan Jimpitan Digital!',
                    '',
                    'Salam hangat,',
                    '*Tim Appsbee Support*'
                ].join('\n')
                : [
                    `❌ *BUKTI PEMBAYARAN DITOLAK*${resendPrefix}`,
                    '',
                    `Halo *${targetName}*,`,
                    'Mohon maaf, bukti transfer pembayaran langganan Anda belum dapat kami verifikasi sehingga status tagihan dikembalikan menjadi *BELUM BAYAR*.',
                    '',
                    `• *ID Tagihan*: #${data.invoiceId}`,
                    `• *Desa*: ${data.villageName}`,
                    `• *Paket*: ${planLabel}`,
                    `• *Total Tagihan*: ${totalFormatted}`,
                    '• *Status*: Belum Bayar (Perlu Upload Ulang)',
                    `• *Waktu*: ${timeFormatted}`,
                    '',
                    'Silakan periksa kembali bukti transfer Anda dan unggah ulang melalui menu Langganan di aplikasi, atau balas pesan ini jika membutuhkan bantuan.',
                    '',
                    'Salam hangat,',
                    '*Tim Appsbee Support*'
                ].join('\n');
            await models_1.ChatMessage.create({
                id: `msg_${(0, uuid_1.v4)()}`,
                villageId: data.villageId,
                senderUid: appsbeeUid,
                senderName: 'Appsbee Support',
                receiverUid: targetUid,
                roomId: userRoomId,
                message: userMsg,
                isRead: false,
                isDeleted: false,
                isEdited: false,
                isForwarded: false
            });
            result.userNotifiedCount++;
            result.recipientNames.push(targetName);
            try {
                const userToken = user.getDataValue('fcmToken');
                if (userToken) {
                    await (0, firebaseService_1.sendChatNotification)(userToken, 'Appsbee Support', isApproved
                        ? `Pembayaran #${data.invoiceId} (${totalFormatted}) telah DISETUJUI (LUNAS). Layanan desa aktif!`
                        : `Bukti pembayaran #${data.invoiceId} ditolak. Silakan unggah ulang bukti transfer.`, appsbeeUid, data.villageId, userRoomId);
                }
            }
            catch (fcmErr) {
                console.warn(`Gagal mengirim FCM verifikasi ke ${targetUid}:`, fcmErr);
            }
        }
        // Sinkronkan status langganan di aplikasi Flutter desa terkait
        try {
            await (0, firebaseService_1.sendSyncNotification)(data.villageId, 'REFRESH_SUBSCRIPTION');
        }
        catch (syncErr) {
            console.warn('Gagal mengirim FCM Sync REFRESH_SUBSCRIPTION:', syncErr);
        }
        // 2. Kirim konfirmasi ke Super Admin & penerima notifikasi pusat tambahan
        const adminMsg = isApproved
            ? [
                `✅ *VERIFIKASI PEMBAYARAN BERHASIL (LUNAS)*${resendPrefix}`,
                '',
                `• *ID Tagihan*: #${data.invoiceId}`,
                `• *Desa*: ${data.villageName}`,
                `• *Paket*: ${planLabel}`,
                `• *Total Bayar*: ${totalFormatted}`,
                ...(data.newEndDate ? [`• *Berlaku Sampai*: ${endDateFormatted}`] : []),
                `• *Notifikasi User*: Terkirim ke ${result.userNotifiedCount} pengurus desa`,
                `• *Waktu*: ${timeFormatted}`
            ].join('\n')
            : [
                `❌ *PEMBAYARAN LANGGANAN DITOLAK*${resendPrefix}`,
                '',
                `• *ID Tagihan*: #${data.invoiceId}`,
                `• *Desa*: ${data.villageName}`,
                `• *Paket*: ${planLabel}`,
                `• *Total Tagihan*: ${totalFormatted}`,
                '• *Status*: Dikembalikan ke BELUM BAYAR (UNPAID)',
                `• *Notifikasi User*: Terkirim ke ${result.userNotifiedCount} pengurus desa`,
                `• *Waktu*: ${timeFormatted}`
            ].join('\n');
        await dispatchToAdminRecipients({
            superadmin,
            appsbeeUid,
            eventVillageId: data.villageId,
            senderName: 'Sistem Pembayaran',
            message: adminMsg,
            pushBody: isApproved
                ? `Tagihan #${data.invoiceId} (${data.villageName}) telah disetujui LUNAS.`
                : `Tagihan #${data.invoiceId} (${data.villageName}) ditolak.`,
            excludeUids: recipients.map(u => u.getDataValue('uid'))
        });
        result.adminNotified = true;
        console.log(`✅ [SaaS Notif] Verifikasi (${action}) #${data.invoiceId} dikirim ke Admin & ${result.userNotifiedCount} pengurus desa.`);
    }
    catch (error) {
        console.error('❌ [SaaS Notif] Gagal mengirim notifikasi verifikasi pembayaran:', error);
    }
    return result;
};
exports.notifySaasPaymentVerified = notifySaasPaymentVerified;
/**
 * Notifikasi pengingat tagihan (untuk kirim ulang pada status UNPAID / EXPIRED).
 */
const notifySaasInvoiceReminder = async (data) => {
    const result = { adminNotified: false, userNotifiedCount: 0, recipientNames: [] };
    try {
        await ensureSystemBotUser();
        const { superadmin, appsbeeUid } = await resolveSuperAdminAccount();
        const planLabel = data.planName
            ? `${data.planName} (${formatDurationId(data.durationMonths)})`
            : formatDurationId(data.durationMonths);
        const totalFormatted = formatRupiahId(data.totalAmount);
        const dueFormatted = formatDateId(data.dueDate);
        const timeFormatted = formatDateTimeWib();
        const isExpired = data.status === 'EXPIRED';
        const recipients = await resolveVillagePaymentRecipients(data.villageId, data.invoiceId, appsbeeUid, data.payerUid);
        for (const user of recipients) {
            const targetUid = user.getDataValue('uid');
            const targetName = user.getDataValue('name') || 'Admin Desa';
            const userRoomId = `PERSONAL_${[appsbeeUid, targetUid].sort().join('_')}`;
            const userMsg = [
                isExpired ? '⚠️ *TAGIHAN LANGGANAN KEDALUWARSA*' : '🧾 *PENGINGAT TAGIHAN LANGGANAN*',
                '',
                `Halo *${targetName}*,`,
                isExpired
                    ? 'Tagihan langganan desa Anda telah melewati batas waktu pembayaran. Silakan pilih paket ulang di menu Langganan aplikasi untuk melanjutkan layanan.'
                    : 'Berikut adalah pengingat untuk tagihan langganan desa Anda yang masih menunggu pembayaran:',
                '',
                `• *ID Tagihan*: #${data.invoiceId}`,
                `• *Desa*: ${data.villageName}`,
                `• *Paket*: ${planLabel}`,
                `• *Total Tagihan*: ${totalFormatted}`,
                `• *Jatuh Tempo*: ${dueFormatted}`,
                `• *Status*: ${isExpired ? 'Kedaluwarsa' : 'Belum Bayar'}`,
                '',
                'Silakan lakukan pembayaran dan unggah bukti transfer melalui aplikasi. Balas pesan ini jika membutuhkan bantuan.',
                '',
                'Salam hangat,',
                '*Tim Appsbee Support*'
            ].join('\n');
            await models_1.ChatMessage.create({
                id: `msg_${(0, uuid_1.v4)()}`,
                villageId: data.villageId,
                senderUid: appsbeeUid,
                senderName: 'Appsbee Support',
                receiverUid: targetUid,
                roomId: userRoomId,
                message: userMsg,
                isRead: false,
                isDeleted: false,
                isEdited: false,
                isForwarded: false
            });
            result.userNotifiedCount++;
            result.recipientNames.push(targetName);
            try {
                const userToken = user.getDataValue('fcmToken');
                if (userToken) {
                    await (0, firebaseService_1.sendChatNotification)(userToken, 'Appsbee Support', `Pengingat Tagihan #${data.invoiceId} (${totalFormatted}) untuk ${data.villageName}.`, appsbeeUid, data.villageId, userRoomId);
                }
            }
            catch (fcmErr) {
                console.warn(`Gagal mengirim FCM pengingat ke ${targetUid}:`, fcmErr);
            }
        }
        // Catat juga ke chat sistem Super Admin & penerima notifikasi pusat tambahan
        const adminMsg = [
            `🔔 *PENGINGAT TAGIHAN DIKIRIM ULANG*`,
            '',
            `• *ID Tagihan*: #${data.invoiceId}`,
            `• *Desa*: ${data.villageName}`,
            `• *Paket*: ${planLabel}`,
            `• *Total Tagihan*: ${totalFormatted}`,
            `• *Status*: ${data.status || 'UNPAID'}`,
            `• *Terkirim ke*: ${result.userNotifiedCount} pengurus desa`,
            `• *Waktu*: ${timeFormatted}`
        ].join('\n');
        await dispatchToAdminRecipients({
            superadmin,
            appsbeeUid,
            eventVillageId: data.villageId,
            senderName: 'Sistem Pembayaran',
            message: adminMsg,
            pushBody: `Pengingat tagihan #${data.invoiceId} (${data.villageName}) dikirim ke ${result.userNotifiedCount} pengurus.`,
            excludeUids: recipients.map(u => u.getDataValue('uid'))
        });
        result.adminNotified = true;
    }
    catch (error) {
        console.error('❌ [SaaS Notif] Gagal mengirim pengingat tagihan:', error);
    }
    return result;
};
exports.notifySaasInvoiceReminder = notifySaasInvoiceReminder;
