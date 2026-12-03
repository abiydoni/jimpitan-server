"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.sendEmergencyAlert = exports.deleteEmergencyContact = exports.updateEmergencyContact = exports.createEmergencyContact = exports.getEmergencyContacts = exports.deleteAnnouncement = exports.updateAnnouncement = exports.createAnnouncement = exports.getAnnouncements = void 0;
const sequelize_1 = require("sequelize");
const uuid_1 = require("uuid");
const models_1 = require("../models");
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
