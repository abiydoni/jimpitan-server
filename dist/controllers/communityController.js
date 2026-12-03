"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.deleteScheduleSwap = exports.updateScheduleSwapStatus = exports.createScheduleSwap = exports.getScheduleSwaps = exports.deleteLetterRequest = exports.updateLetterRequestStatus = exports.createLetterRequest = exports.getLetterRequests = exports.deleteCitizenReport = exports.updateCitizenReportStatus = exports.createCitizenReport = exports.getCitizenReports = exports.sendEmergencyAlert = exports.deleteEmergencyContact = exports.updateEmergencyContact = exports.createEmergencyContact = exports.getEmergencyContacts = exports.deleteAnnouncement = exports.updateAnnouncement = exports.createAnnouncement = exports.getAnnouncements = void 0;
const sequelize_1 = require("sequelize");
const uuid_1 = require("uuid");
const models_1 = require("../models");
const authMiddleware_1 = require("../middlewares/authMiddleware");
const firebaseService_1 = require("../services/firebaseService");
/**
 * Helper: kirim notifikasi FCM ke seluruh warga aktif di 1 desa (kecuali pengirim opsional).
 */
async function broadcastVillageFcm(villageId, title, body, roomId, excludeUid) {
    try {
        const users = await models_1.User.findAll({
            where: {
                villageId,
                fcmToken: { [sequelize_1.Op.and]: [{ [sequelize_1.Op.ne]: null }, { [sequelize_1.Op.ne]: '' }] },
            },
            attributes: ['uid', 'fcmToken', 'status', 'statusHidup'],
        });
        const tokens = new Set();
        for (const u of users) {
            const uid = String(u.getDataValue('uid') || '');
            if (excludeUid && uid === excludeUid)
                continue;
            const status = String(u.getDataValue('status') || 'ACTIVE').toUpperCase();
            if (status && status !== 'ACTIVE')
                continue;
            const hidup = String(u.getDataValue('statusHidup') || 'Hidup').toLowerCase();
            if (hidup && hidup !== 'aktif' && hidup !== 'hidup')
                continue;
            const tok = String(u.getDataValue('fcmToken') || '').trim();
            if (tok)
                tokens.add(tok);
        }
        const tokenList = Array.from(tokens);
        let sent = 0;
        const batchSize = 25;
        for (let i = 0; i < tokenList.length; i += batchSize) {
            const batch = tokenList.slice(i, i + batchSize);
            await Promise.allSettled(batch.map(async (tok) => {
                await (0, firebaseService_1.sendChatNotification)(tok, title, body, villageId, roomId, 'SYSTEM');
                sent++;
            }));
        }
        return sent;
    }
    catch (err) {
        console.error('broadcastVillageFcm error:', err);
        return 0;
    }
}
// ============================================================
// PENGUMUMAN & AGENDA RT (Announcements)
// ============================================================
const getAnnouncements = async (req, res) => {
    try {
        const villageId = String(req.params.villageId || '').trim();
        if (!villageId) {
            res.status(400).json({ success: false, message: 'villageId wajib diisi' });
            return;
        }
        const items = await models_1.Announcement.findAll({
            where: { villageId },
            order: [
                ['isPinned', 'DESC'],
                ['createdAt', 'DESC'],
            ],
        });
        res.json({ success: true, data: items });
    }
    catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};
exports.getAnnouncements = getAnnouncements;
const createAnnouncement = async (req, res) => {
    try {
        const villageId = String(req.params.villageId || '').trim();
        const { title, content, category, eventDate, eventLocation, isPinned, createdByName, notifyCitizens, } = req.body;
        if (!villageId || !title || !content) {
            res.status(400).json({ success: false, message: 'Judul dan isi pengumuman wajib diisi' });
            return;
        }
        const cleanTitle = String(title).trim();
        const cleanContent = String(content).trim();
        const cleanCategory = String(category || 'UMUM').trim().toUpperCase();
        const authorUid = req.firebaseUser?.uid || null;
        const authorName = String(createdByName || 'Pengurus RT').trim();
        const item = await models_1.Announcement.create({
            id: `ann_${(0, uuid_1.v4)()}`,
            villageId,
            title: cleanTitle,
            content: cleanContent,
            category: cleanCategory,
            eventDate: eventDate ? String(eventDate).trim() : null,
            eventLocation: eventLocation ? String(eventLocation).trim() : null,
            isPinned: Boolean(isPinned),
            createdByUid: authorUid,
            createdByName: authorName,
        });
        res.status(201).json({ success: true, data: item });
        // Kirim notifikasi & ringkasan ke Grup Chat RT di background jika diaktifkan
        if (notifyCitizens !== false) {
            process.nextTick(async () => {
                try {
                    const roomId = `GROUP_${villageId}`;
                    const lines = [
                        `📢 *PENGUMUMAN RT (${cleanCategory})*`,
                        `━━━━━━━━━━━━━━━━━━━━`,
                        `*${cleanTitle}*`,
                        '',
                        cleanContent,
                    ];
                    if (eventDate)
                        lines.push(`\n📅 Waktu: ${String(eventDate).trim()}`);
                    if (eventLocation)
                        lines.push(`📍 Lokasi: ${String(eventLocation).trim()}`);
                    lines.push(`━━━━━━━━━━━━━━━━━━━━\n_Diumumkan oleh ${authorName}_`);
                    await models_1.ChatMessage.create({
                        id: `msg_${(0, uuid_1.v4)()}`,
                        villageId,
                        senderUid: 'SYSTEM',
                        senderName: `📢 ${authorName}`,
                        receiverUid: null,
                        roomId,
                        message: lines.join('\n'),
                    });
                    await broadcastVillageFcm(villageId, `📢 Pengumuman: ${cleanTitle}`, cleanContent.length > 100 ? `${cleanContent.slice(0, 97)}...` : cleanContent, roomId, authorUid || undefined);
                }
                catch (bgErr) {
                    console.error('Error broadcasting announcement:', bgErr);
                }
            });
        }
    }
    catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};
exports.createAnnouncement = createAnnouncement;
const updateAnnouncement = async (req, res) => {
    try {
        const id = String(req.params.id || '').trim();
        const item = await models_1.Announcement.findByPk(id);
        if (!item) {
            res.status(404).json({ success: false, message: 'Pengumuman tidak ditemukan' });
            return;
        }
        const { title, content, category, eventDate, eventLocation, isPinned } = req.body;
        await item.update({
            ...(title !== undefined ? { title: String(title).trim() } : {}),
            ...(content !== undefined ? { content: String(content).trim() } : {}),
            ...(category !== undefined ? { category: String(category).trim().toUpperCase() } : {}),
            ...(eventDate !== undefined ? { eventDate: eventDate ? String(eventDate).trim() : null } : {}),
            ...(eventLocation !== undefined ? { eventLocation: eventLocation ? String(eventLocation).trim() : null } : {}),
            ...(isPinned !== undefined ? { isPinned: Boolean(isPinned) } : {}),
        });
        res.json({ success: true, data: item });
    }
    catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};
exports.updateAnnouncement = updateAnnouncement;
const deleteAnnouncement = async (req, res) => {
    try {
        const id = String(req.params.id || '').trim();
        const deleted = await models_1.Announcement.destroy({ where: { id } });
        if (!deleted) {
            res.status(404).json({ success: false, message: 'Pengumuman tidak ditemukan' });
            return;
        }
        res.json({ success: true, message: 'Pengumuman berhasil dihapus' });
    }
    catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};
exports.deleteAnnouncement = deleteAnnouncement;
// ============================================================
// KONTAK PENTING & DARURAT RT (Emergency Contacts & Panic Alert)
// ============================================================
const getEmergencyContacts = async (req, res) => {
    try {
        const villageId = String(req.params.villageId || '').trim();
        if (!villageId) {
            res.status(400).json({ success: false, message: 'villageId wajib diisi' });
            return;
        }
        const items = await models_1.EmergencyContact.findAll({
            where: { villageId },
            order: [
                ['sortOrder', 'ASC'],
                ['name', 'ASC'],
            ],
        });
        res.json({ success: true, data: items });
    }
    catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};
exports.getEmergencyContacts = getEmergencyContacts;
const createEmergencyContact = async (req, res) => {
    try {
        const villageId = String(req.params.villageId || '').trim();
        const { name, roleLabel, phone, category, notes, sortOrder } = req.body;
        if (!villageId || !name || !phone) {
            res.status(400).json({ success: false, message: 'Nama dan nomor telepon wajib diisi' });
            return;
        }
        const item = await models_1.EmergencyContact.create({
            id: `emg_${(0, uuid_1.v4)()}`,
            villageId,
            name: String(name).trim(),
            roleLabel: roleLabel ? String(roleLabel).trim() : null,
            phone: String(phone).trim(),
            category: String(category || 'RT').trim().toUpperCase(),
            notes: notes ? String(notes).trim() : null,
            sortOrder: Number.isFinite(Number(sortOrder)) ? Number(sortOrder) : 0,
        });
        res.status(201).json({ success: true, data: item });
    }
    catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};
exports.createEmergencyContact = createEmergencyContact;
const updateEmergencyContact = async (req, res) => {
    try {
        const id = String(req.params.id || '').trim();
        const item = await models_1.EmergencyContact.findByPk(id);
        if (!item) {
            res.status(404).json({ success: false, message: 'Kontak darurat tidak ditemukan' });
            return;
        }
        const { name, roleLabel, phone, category, notes, sortOrder } = req.body;
        await item.update({
            ...(name !== undefined ? { name: String(name).trim() } : {}),
            ...(roleLabel !== undefined ? { roleLabel: roleLabel ? String(roleLabel).trim() : null } : {}),
            ...(phone !== undefined ? { phone: String(phone).trim() } : {}),
            ...(category !== undefined ? { category: String(category).trim().toUpperCase() } : {}),
            ...(notes !== undefined ? { notes: notes ? String(notes).trim() : null } : {}),
            ...(sortOrder !== undefined ? { sortOrder: Number(sortOrder) || 0 } : {}),
        });
        res.json({ success: true, data: item });
    }
    catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};
exports.updateEmergencyContact = updateEmergencyContact;
const deleteEmergencyContact = async (req, res) => {
    try {
        const id = String(req.params.id || '').trim();
        const deleted = await models_1.EmergencyContact.destroy({ where: { id } });
        if (!deleted) {
            res.status(404).json({ success: false, message: 'Kontak darurat tidak ditemukan' });
            return;
        }
        res.json({ success: true, message: 'Kontak darurat berhasil dihapus' });
    }
    catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};
exports.deleteEmergencyContact = deleteEmergencyContact;
/**
 * POST /api/community/:villageId/emergency-alert
 * Mengirim sinyal darurat warga ke Chat Grup Desa + push notifikasi prioritas tinggi ke seluruh warga & pengurus.
 */
const sendEmergencyAlert = async (req, res) => {
    try {
        const villageId = String(req.params.villageId || '').trim();
        const { alertType, notes, reporterName, reporterAddress, reporterPhone } = req.body;
        if (!villageId || !alertType) {
            res.status(400).json({ success: false, message: 'Jenis keadaan darurat wajib dipilih' });
            return;
        }
        const uid = req.firebaseUser?.uid || 'SYSTEM';
        let finalName = String(reporterName || '').trim();
        let finalAddress = String(reporterAddress || '').trim();
        let finalPhone = String(reporterPhone || '').trim();
        if (uid !== 'SYSTEM' && (!finalName || !finalAddress)) {
            const user = await models_1.User.findByPk(uid);
            if (user) {
                if (!finalName)
                    finalName = String(user.getDataValue('name') || 'Warga');
                if (!finalAddress)
                    finalAddress = String(user.getDataValue('alamat') || '-');
                if (!finalPhone)
                    finalPhone = String(user.getDataValue('phoneNumber') || '-');
            }
        }
        const cleanType = String(alertType).trim();
        const cleanNotes = String(notes || '').trim();
        const roomId = `GROUP_${villageId}`;
        const timeStr = new Date().toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' });
        const lines = [
            `🚨 *LAPORAN DARURAT LINGKUNGAN* 🚨`,
            `━━━━━━━━━━━━━━━━━━━━`,
            `⚠️ Kejadian : *${cleanType}*`,
            `👤 Pelapor  : *${finalName || 'Warga'}*`,
            `🏠 Alamat   : ${finalAddress || '-'}`,
        ];
        if (finalPhone && finalPhone !== '-') {
            lines.push(`📞 HP/WA    : ${finalPhone}`);
        }
        if (cleanNotes) {
            lines.push(`📝 Keterangan: ${cleanNotes}`);
        }
        lines.push(`⏰ Waktu    : ${timeStr} WIB`);
        lines.push(`━━━━━━━━━━━━━━━━━━━━`);
        lines.push(`_Mohon perhatian pengurus RT & warga sekitar segera membantu!_`);
        const msgText = lines.join('\n');
        await models_1.ChatMessage.create({
            id: `msg_${(0, uuid_1.v4)()}`,
            villageId,
            senderUid: uid,
            senderName: `🚨 ${finalName || 'DARURAT'}`,
            receiverUid: null,
            roomId,
            message: msgText,
        });
        res.status(201).json({
            success: true,
            message: 'Laporan darurat berhasil dikirim ke Grup Warga & Pengurus RT.',
        });
        // Kirim push notification prioritas tinggi ke seluruh warga & pengurus aktif desa
        process.nextTick(async () => {
            await broadcastVillageFcm(villageId, `🚨 DARURAT: ${cleanType}`, `${finalName || 'Warga'} (${finalAddress || 'Lingkungan RT'}) butuh bantuan segera!${cleanNotes ? ` — ${cleanNotes}` : ''}`, roomId, uid !== 'SYSTEM' ? uid : undefined);
        });
    }
    catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};
exports.sendEmergencyAlert = sendEmergencyAlert;
// ============================================================
// HELPER NOTIFIKASI ADMIN DESA & WARGA SPESIFIK (FASE 2)
// ============================================================
async function isVillageAdminOrSuper(uid, email, villageId) {
    if (await (0, authMiddleware_1.isSuperAdminUser)(uid, email))
        return true;
    const adminRole = await models_1.Role.findOne({
        where: {
            userId: uid,
            villageId,
            name: { [sequelize_1.Op.in]: ['ADMIN_DESA', 'KETUA_RT', 'PENGURUS', 'SEKRETARIS'] },
        },
    });
    return Boolean(adminRole);
}
async function notifyVillageAdminsFcm(villageId, title, body, excludeUid) {
    try {
        const adminRoles = await models_1.Role.findAll({
            where: {
                villageId,
                name: { [sequelize_1.Op.in]: ['ADMIN_DESA', 'KETUA_RT', 'PENGURUS', 'SEKRETARIS'] },
            },
            attributes: ['userId'],
        });
        const uids = Array.from(new Set(adminRoles
            .map((r) => String(r.getDataValue('userId') || '').trim())
            .filter((id) => id !== '' && id !== excludeUid)));
        if (uids.length === 0)
            return;
        const admins = await models_1.User.findAll({
            where: {
                uid: { [sequelize_1.Op.in]: uids },
                fcmToken: { [sequelize_1.Op.and]: [{ [sequelize_1.Op.ne]: null }, { [sequelize_1.Op.ne]: '' }] },
            },
            attributes: ['fcmToken'],
        });
        const tokens = Array.from(new Set(admins
            .map((u) => String(u.getDataValue('fcmToken') || '').trim())
            .filter(Boolean)));
        const roomId = `GROUP_${villageId}`;
        await Promise.allSettled(tokens.map((tok) => (0, firebaseService_1.sendChatNotification)(tok, title, body, villageId, roomId, 'SYSTEM')));
    }
    catch (err) {
        console.error('notifyVillageAdminsFcm error:', err);
    }
}
async function notifyUserFcm(targetUid, villageId, title, body) {
    try {
        if (!targetUid)
            return;
        const u = await models_1.User.findByPk(targetUid, { attributes: ['fcmToken'] });
        const tok = String(u?.getDataValue('fcmToken') || '').trim();
        if (!tok)
            return;
        await (0, firebaseService_1.sendChatNotification)(tok, title, body, villageId, `GROUP_${villageId}`, 'SYSTEM');
    }
    catch (err) {
        console.error('notifyUserFcm error:', err);
    }
}
function toRomanMonth(month1Based) {
    const romans = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
    return romans[month1Based - 1] || 'I';
}
// ============================================================
// LAPOR WARGA / PENGADUAN & ASPIRASI (Citizen Reports)
// ============================================================
const getCitizenReports = async (req, res) => {
    try {
        const villageId = String(req.params.villageId || '').trim();
        if (!villageId) {
            res.status(400).json({ success: false, message: 'villageId wajib diisi' });
            return;
        }
        const items = await models_1.CitizenReport.findAll({
            where: { villageId },
            order: [['createdAt', 'DESC']],
        });
        res.json({ success: true, data: items });
    }
    catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};
exports.getCitizenReports = getCitizenReports;
const createCitizenReport = async (req, res) => {
    try {
        const villageId = String(req.params.villageId || '').trim();
        const { category, title, description, location, photoBase64, reporterName, reporterAddress } = req.body;
        if (!villageId || !title || !description) {
            res.status(400).json({ success: false, message: 'Judul dan uraian laporan wajib diisi' });
            return;
        }
        const uid = req.firebaseUser?.uid || 'UNKNOWN';
        let finalName = String(reporterName || '').trim();
        let finalAddress = String(reporterAddress || '').trim();
        if (uid !== 'UNKNOWN' && (!finalName || !finalAddress)) {
            const user = await models_1.User.findByPk(uid);
            if (user) {
                if (!finalName)
                    finalName = String(user.getDataValue('name') || 'Warga');
                if (!finalAddress)
                    finalAddress = String(user.getDataValue('alamat') || '');
            }
        }
        const item = await models_1.CitizenReport.create({
            id: `rep_${(0, uuid_1.v4)()}`,
            villageId,
            reporterUid: uid,
            reporterName: finalName || 'Warga',
            reporterAddress: finalAddress || null,
            category: String(category || 'FASILITAS').trim().toUpperCase(),
            title: String(title).trim(),
            description: String(description).trim(),
            location: location ? String(location).trim() : null,
            photoBase64: photoBase64 ? String(photoBase64) : null,
            status: 'MENUNGGU',
        });
        res.status(201).json({ success: true, data: item });
        process.nextTick(async () => {
            await notifyVillageAdminsFcm(villageId, `📝 Laporan Warga Baru: ${String(title).trim()}`, `${finalName || 'Warga'}: ${String(description).trim().slice(0, 90)}`, uid);
        });
    }
    catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};
exports.createCitizenReport = createCitizenReport;
const updateCitizenReportStatus = async (req, res) => {
    try {
        const id = String(req.params.id || '').trim();
        const item = await models_1.CitizenReport.findByPk(id);
        if (!item) {
            res.status(404).json({ success: false, message: 'Laporan warga tidak ditemukan' });
            return;
        }
        const { status, adminResponse, handledByName } = req.body;
        const nextStatus = status ? String(status).trim().toUpperCase() : item.getDataValue('status');
        const allowedStatuses = ['MENUNGGU', 'DIPROSES', 'SELESAI', 'DITOLAK'];
        if (!allowedStatuses.includes(nextStatus)) {
            res.status(400).json({ success: false, message: 'Status laporan tidak valid' });
            return;
        }
        await item.update({
            status: nextStatus,
            ...(adminResponse !== undefined ? { adminResponse: adminResponse ? String(adminResponse).trim() : null } : {}),
            handledByName: handledByName ? String(handledByName).trim() : 'Pengurus RT',
            handledAt: new Date(),
        });
        res.json({ success: true, data: item });
        const reporterUid = String(item.getDataValue('reporterUid') || '');
        const villageId = String(item.getDataValue('villageId') || '');
        const title = String(item.getDataValue('title') || 'Laporan Anda');
        if (reporterUid && reporterUid !== req.firebaseUser?.uid) {
            process.nextTick(async () => {
                const respNote = adminResponse ? ` — ${String(adminResponse).trim()}` : '';
                await notifyUserFcm(reporterUid, villageId, `📋 Status Laporan: ${nextStatus}`, `"${title}" kini berstatus ${nextStatus}${respNote}`);
            });
        }
    }
    catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};
exports.updateCitizenReportStatus = updateCitizenReportStatus;
const deleteCitizenReport = async (req, res) => {
    try {
        const id = String(req.params.id || '').trim();
        const item = await models_1.CitizenReport.findByPk(id);
        if (!item) {
            res.status(404).json({ success: false, message: 'Laporan tidak ditemukan' });
            return;
        }
        const uid = req.firebaseUser?.uid || '';
        const isOwner = uid !== '' && uid === String(item.getDataValue('reporterUid') || '');
        const isAdmin = await isVillageAdminOrSuper(uid, req.firebaseUser?.email, String(item.getDataValue('villageId') || ''));
        if (!isOwner && !isAdmin) {
            res.status(403).json({ success: false, message: 'Tidak diizinkan menghapus laporan warga lain' });
            return;
        }
        await item.destroy();
        res.json({ success: true, message: 'Laporan berhasil dihapus' });
    }
    catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};
exports.deleteCitizenReport = deleteCitizenReport;
// ============================================================
// PENGAJUAN SURAT PENGANTAR RT ONLINE (Letter Requests)
// ============================================================
const getLetterRequests = async (req, res) => {
    try {
        const villageId = String(req.params.villageId || '').trim();
        if (!villageId) {
            res.status(400).json({ success: false, message: 'villageId wajib diisi' });
            return;
        }
        const uid = req.firebaseUser?.uid || '';
        const isAdmin = await isVillageAdminOrSuper(uid, req.firebaseUser?.email, villageId);
        const mineOnly = String(req.query.mineOnly || '') === '1';
        // Demi privasi NIK/No KK, warga biasa hanya melihat pengajuan surat miliknya sendiri
        const whereClause = { villageId };
        if (!isAdmin || mineOnly) {
            whereClause.requesterUid = uid;
        }
        const items = await models_1.LetterRequest.findAll({
            where: whereClause,
            order: [['createdAt', 'DESC']],
        });
        res.json({ success: true, data: items, isAdmin });
    }
    catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};
exports.getLetterRequests = getLetterRequests;
const createLetterRequest = async (req, res) => {
    try {
        const villageId = String(req.params.villageId || '').trim();
        const { letterType, purpose, notes, requesterName, nik, noKK, jenisKelamin, tempatTanggalLahir, agama, pekerjaan, alamat, } = req.body;
        if (!villageId || !letterType || !purpose) {
            res.status(400).json({ success: false, message: 'Jenis surat dan keperluan wajib diisi' });
            return;
        }
        const uid = req.firebaseUser?.uid || 'UNKNOWN';
        let user = null;
        if (uid !== 'UNKNOWN') {
            user = await models_1.User.findByPk(uid);
        }
        const ttlFromProfile = user
            ? [user.getDataValue('tempatLahir'), user.getDataValue('tanggalLahir')].filter(Boolean).join(', ')
            : '';
        const finalName = String(requesterName || user?.getDataValue('name') || 'Warga').trim();
        const cleanType = String(letterType).trim();
        const cleanPurpose = String(purpose).trim();
        const item = await models_1.LetterRequest.create({
            id: `ltr_${(0, uuid_1.v4)()}`,
            villageId,
            requesterUid: uid,
            requesterName: finalName,
            nik: nik ? String(nik).trim() : (user?.getDataValue('nik') || null),
            noKK: noKK ? String(noKK).trim() : (user?.getDataValue('noKK') || null),
            jenisKelamin: jenisKelamin ? String(jenisKelamin).trim() : (user?.getDataValue('jenisKelamin') || null),
            tempatTanggalLahir: tempatTanggalLahir ? String(tempatTanggalLahir).trim() : (ttlFromProfile || null),
            agama: agama ? String(agama).trim() : (user?.getDataValue('agama') || null),
            pekerjaan: pekerjaan ? String(pekerjaan).trim() : (user?.getDataValue('pekerjaan') || null),
            alamat: alamat ? String(alamat).trim() : (user?.getDataValue('alamat') || null),
            letterType: cleanType,
            purpose: cleanPurpose,
            notes: notes ? String(notes).trim() : null,
            status: 'MENUNGGU',
        });
        res.status(201).json({ success: true, data: item });
        process.nextTick(async () => {
            await notifyVillageAdminsFcm(villageId, `📄 Pengajuan Surat Baru: ${cleanType}`, `${finalName} mengajukan ${cleanType} (${cleanPurpose.slice(0, 75)})`, uid);
        });
    }
    catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};
exports.createLetterRequest = createLetterRequest;
const updateLetterRequestStatus = async (req, res) => {
    try {
        const id = String(req.params.id || '').trim();
        const item = await models_1.LetterRequest.findByPk(id);
        if (!item) {
            res.status(404).json({ success: false, message: 'Pengajuan surat tidak ditemukan' });
            return;
        }
        const villageId = String(item.getDataValue('villageId') || '');
        const uid = req.firebaseUser?.uid || '';
        const isAdmin = await isVillageAdminOrSuper(uid, req.firebaseUser?.email, villageId);
        if (!isAdmin) {
            res.status(403).json({ success: false, message: 'Hanya Pengurus/Admin RT yang dapat memproses pengajuan surat' });
            return;
        }
        const { status, adminNotes, letterNumber, approvedByName } = req.body;
        const nextStatus = status ? String(status).trim().toUpperCase() : item.getDataValue('status');
        const allowedStatuses = ['MENUNGGU', 'DISETUJUI', 'DITOLAK'];
        if (!allowedStatuses.includes(nextStatus)) {
            res.status(400).json({ success: false, message: 'Status surat tidak valid' });
            return;
        }
        let finalLetterNumber = letterNumber ? String(letterNumber).trim() : (item.getDataValue('letterNumber') || null);
        if (nextStatus === 'DISETUJUI' && !finalLetterNumber) {
            const now = new Date();
            const year = now.getFullYear();
            const monthRoman = toRomanMonth(now.getMonth() + 1);
            const countApproved = await models_1.LetterRequest.count({
                where: {
                    villageId,
                    status: 'DISETUJUI',
                    createdAt: { [sequelize_1.Op.gte]: new Date(`${year}-01-01T00:00:00+07:00`) },
                },
            });
            const seq = String(countApproved + 1).padStart(3, '0');
            finalLetterNumber = `${seq}/SP-RT/${monthRoman}/${year}`;
        }
        let approver = approvedByName ? String(approvedByName).trim() : '';
        if (!approver && uid) {
            const adminUser = await models_1.User.findByPk(uid, { attributes: ['name'] });
            approver = String(adminUser?.getDataValue('name') || 'Ketua RT');
        }
        await item.update({
            status: nextStatus,
            letterNumber: finalLetterNumber,
            ...(adminNotes !== undefined ? { adminNotes: adminNotes ? String(adminNotes).trim() : null } : {}),
            approvedByName: approver || 'Ketua RT',
            approvedAt: new Date(),
        });
        res.json({ success: true, data: item });
        const requesterUid = String(item.getDataValue('requesterUid') || '');
        const letterType = String(item.getDataValue('letterType') || 'Surat Pengantar');
        if (requesterUid && requesterUid !== uid) {
            process.nextTick(async () => {
                const msg = nextStatus === 'DISETUJUI'
                    ? `${letterType} Anda telah DISETUJUI (${finalLetterNumber}). Silakan unduh/cetak PDF di menu Layanan Warga.`
                    : `${letterType} Anda berstatus ${nextStatus}${adminNotes ? ` — ${String(adminNotes).trim()}` : ''}`;
                await notifyUserFcm(requesterUid, villageId, nextStatus === 'DISETUJUI' ? '✅ Surat Pengantar Disetujui' : `📄 Status Surat: ${nextStatus}`, msg);
            });
        }
    }
    catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};
exports.updateLetterRequestStatus = updateLetterRequestStatus;
const deleteLetterRequest = async (req, res) => {
    try {
        const id = String(req.params.id || '').trim();
        const item = await models_1.LetterRequest.findByPk(id);
        if (!item) {
            res.status(404).json({ success: false, message: 'Pengajuan surat tidak ditemukan' });
            return;
        }
        const uid = req.firebaseUser?.uid || '';
        const isOwner = uid !== '' && uid === String(item.getDataValue('requesterUid') || '');
        const isAdmin = await isVillageAdminOrSuper(uid, req.firebaseUser?.email, String(item.getDataValue('villageId') || ''));
        if (!isOwner && !isAdmin) {
            res.status(403).json({ success: false, message: 'Tidak diizinkan menghapus pengajuan surat warga lain' });
            return;
        }
        await item.destroy();
        res.json({ success: true, message: 'Pengajuan surat berhasil dihapus' });
    }
    catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};
exports.deleteLetterRequest = deleteLetterRequest;
// ============================================================
// IZIN / TUKAR JADWAL RONDA (Schedule Swaps)
// ============================================================
const getScheduleSwaps = async (req, res) => {
    try {
        const villageId = String(req.params.villageId || '').trim();
        if (!villageId) {
            res.status(400).json({ success: false, message: 'villageId wajib diisi' });
            return;
        }
        const items = await models_1.ScheduleSwap.findAll({
            where: { villageId },
            order: [['createdAt', 'DESC']],
            limit: 50,
        });
        res.json({ success: true, data: items });
    }
    catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};
exports.getScheduleSwaps = getScheduleSwaps;
const createScheduleSwap = async (req, res) => {
    try {
        const villageId = String(req.params.villageId || '').trim();
        const { type, dutyDate, shiftDay, replacementUid, replacementName, reason, requesterName, notifyGroup } = req.body;
        if (!villageId || !dutyDate || !shiftDay || !reason) {
            res.status(400).json({ success: false, message: 'Tanggal, hari jaga, dan alasan wajib diisi' });
            return;
        }
        const uid = req.firebaseUser?.uid || 'UNKNOWN';
        let finalName = String(requesterName || '').trim();
        if (!finalName && uid !== 'UNKNOWN') {
            const u = await models_1.User.findByPk(uid, { attributes: ['name'] });
            finalName = String(u?.getDataValue('name') || 'Warga');
        }
        const cleanType = String(type || 'IZIN').trim().toUpperCase() === 'TUKAR' ? 'TUKAR' : 'IZIN';
        const cleanDate = String(dutyDate).trim();
        const cleanDay = String(shiftDay).trim();
        const cleanReason = String(reason).trim();
        const cleanRepName = replacementName ? String(replacementName).trim() : null;
        const cleanRepUid = replacementUid ? String(replacementUid).trim() : null;
        const item = await models_1.ScheduleSwap.create({
            id: `swp_${(0, uuid_1.v4)()}`,
            villageId,
            requesterUid: uid,
            requesterName: finalName || 'Warga',
            type: cleanType,
            dutyDate: cleanDate,
            shiftDay: cleanDay,
            replacementUid: cleanRepUid,
            replacementName: cleanRepName,
            reason: cleanReason,
            status: 'MENUNGGU',
        });
        res.status(201).json({ success: true, data: item });
        process.nextTick(async () => {
            try {
                const label = cleanType === 'TUKAR' ? 'Tukar Jadwal Ronda' : 'Izin Jaga Ronda';
                const repInfo = cleanRepName ? ` (Pengganti: ${cleanRepName})` : '';
                if (notifyGroup !== false) {
                    const roomId = `GROUP_${villageId}`;
                    const lines = [
                        `🔄 *${label.toUpperCase()}*`,
                        `━━━━━━━━━━━━━━━━━━━━`,
                        `👤 Petugas : *${finalName || 'Warga'}*`,
                        `📅 Jadwal  : ${cleanDay}, ${cleanDate}`,
                        ...(cleanRepName ? [`🤝 Pengganti: *${cleanRepName}*`] : []),
                        `📝 Alasan  : ${cleanReason}`,
                        `━━━━━━━━━━━━━━━━━━━━`,
                        `_Mohon koordinasi pengurus / regu ronda._`,
                    ];
                    await models_1.ChatMessage.create({
                        id: `msg_${(0, uuid_1.v4)()}`,
                        villageId,
                        senderUid: uid,
                        senderName: finalName || 'Warga',
                        receiverUid: null,
                        roomId,
                        message: lines.join('\n'),
                    });
                }
                await notifyVillageAdminsFcm(villageId, `🔄 ${label}`, `${finalName || 'Warga'} mengajukan ${label.toLowerCase()} (${cleanDay}, ${cleanDate})${repInfo}`, uid);
                if (cleanRepUid && cleanRepUid !== uid) {
                    await notifyUserFcm(cleanRepUid, villageId, `🤝 Permintaan Pengganti Jaga Ronda`, `${finalName || 'Warga'} menunjuk Anda sebagai pengganti ronda pada ${cleanDay}, ${cleanDate}.`);
                }
            }
            catch (err) {
                console.error('Error notifying schedule swap:', err);
            }
        });
    }
    catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};
exports.createScheduleSwap = createScheduleSwap;
const updateScheduleSwapStatus = async (req, res) => {
    try {
        const id = String(req.params.id || '').trim();
        const item = await models_1.ScheduleSwap.findByPk(id);
        if (!item) {
            res.status(404).json({ success: false, message: 'Pengajuan izin/tukar jadwal tidak ditemukan' });
            return;
        }
        const villageId = String(item.getDataValue('villageId') || '');
        const uid = req.firebaseUser?.uid || '';
        const isAdmin = await isVillageAdminOrSuper(uid, req.firebaseUser?.email, villageId);
        if (!isAdmin) {
            res.status(403).json({ success: false, message: 'Hanya Pengurus/Admin RT yang dapat memproses izin jadwal' });
            return;
        }
        const { status, adminNotes, handledByName } = req.body;
        const nextStatus = status ? String(status).trim().toUpperCase() : item.getDataValue('status');
        if (!['MENUNGGU', 'DISETUJUI', 'DITOLAK'].includes(nextStatus)) {
            res.status(400).json({ success: false, message: 'Status tidak valid' });
            return;
        }
        await item.update({
            status: nextStatus,
            ...(adminNotes !== undefined ? { adminNotes: adminNotes ? String(adminNotes).trim() : null } : {}),
            handledByName: handledByName ? String(handledByName).trim() : 'Pengurus RT',
        });
        res.json({ success: true, data: item });
        const reqUid = String(item.getDataValue('requesterUid') || '');
        const dutyDate = String(item.getDataValue('dutyDate') || '');
        if (reqUid && reqUid !== uid) {
            process.nextTick(async () => {
                await notifyUserFcm(reqUid, villageId, nextStatus === 'DISETUJUI' ? '✅ Izin/Tukar Ronda Disetujui' : `🔄 Status Izin Ronda: ${nextStatus}`, `Pengajuan izin/tukar jaga tanggal ${dutyDate} berstatus ${nextStatus}.${adminNotes ? ` (${String(adminNotes).trim()})` : ''}`);
            });
        }
    }
    catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};
exports.updateScheduleSwapStatus = updateScheduleSwapStatus;
const deleteScheduleSwap = async (req, res) => {
    try {
        const id = String(req.params.id || '').trim();
        const item = await models_1.ScheduleSwap.findByPk(id);
        if (!item) {
            res.status(404).json({ success: false, message: 'Pengajuan tidak ditemukan' });
            return;
        }
        const uid = req.firebaseUser?.uid || '';
        const isOwner = uid !== '' && uid === String(item.getDataValue('requesterUid') || '');
        const isAdmin = await isVillageAdminOrSuper(uid, req.firebaseUser?.email, String(item.getDataValue('villageId') || ''));
        if (!isOwner && !isAdmin) {
            res.status(403).json({ success: false, message: 'Tidak diizinkan menghapus pengajuan orang lain' });
            return;
        }
        await item.destroy();
        res.json({ success: true, message: 'Pengajuan berhasil dihapus' });
    }
    catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};
exports.deleteScheduleSwap = deleteScheduleSwap;
