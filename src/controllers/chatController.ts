import { Request, Response } from 'express';
import { AuthRequest } from '../middlewares/authMiddleware';
import { User, Village, sequelize, ChatMessage as Message, GroupReadState } from '../models';
import { Op, QueryTypes } from 'sequelize';
import { sendChatNotification } from '../services/firebaseService';
import { v4 as uuidv4 } from 'uuid';

export const sendMessage = async (req: AuthRequest, res: Response): Promise<void> => {
  const { villageId } = req.params;
  const { senderUid, receiverUid, roomId, senderName, message, replyToId, replyToMessage, replyToSenderName, isForwarded } = req.body;
  const firebaseUser = req.firebaseUser;

  // Validasi: pengirim harus memiliki Firebase token yang valid dan sesuai
  if (!firebaseUser || firebaseUser.uid !== senderUid) {
    res.status(403).json({ success: false, message: 'Akses ditolak: token tidak valid atau tidak sesuai' });
    return;
  }

  if (!message || !senderName) {
    res.status(400).json({ success: false, message: 'Parameter tidak lengkap' });
    return;
  }

  try {
    let actualVillageId: string | null = (villageId as string) === 'ALL' ? null : (villageId as string);
    
    // Jika Super Admin mengirim pesan personal, ambil villageId dari receiver agar pesan tercatat di desa yang benar
    if (!actualVillageId && receiverUid) {
      const receiver = await User.findOne({ where: { uid: receiverUid } });
      if (receiver) {
        actualVillageId = receiver.getDataValue('villageId') || null;
      }
    }

    // 1. Simpan pesan ke database
    await Message.create({
      id: `msg_${uuidv4()}`,
      villageId: actualVillageId, // null jika lintas desa (Super Admin global)
      senderUid,
      receiverUid,
      roomId,
      message,
      senderName,
      replyToId,
      replyToMessage,
      replyToSenderName,
      isForwarded: isForwarded || false,
    });

    // Respon ke client secepatnya, jangan tunggu notifikasi terkirim
    res.status(201).json({ success: true, message: 'Pesan terkirim' });

    // 2. Kirim notifikasi di background (setelah merespon client)
    process.nextTick(async () => {
      try {
        if (receiverUid) {
          // --- PERSONAL CHAT: kirim notifikasi ke penerima spesifik ---
          const receiver = await User.findOne({ where: { uid: receiverUid } });
          const receiverToken = receiver?.getDataValue('fcmToken');

          if (receiverToken && typeof roomId === 'string') {
            await sendChatNotification(
              receiverToken,
              senderName,
              message,
              senderUid,
              actualVillageId || '', // FCM data harus string, gunakan '' jika null
              roomId
            );
          }
        } else if (roomId && typeof roomId === 'string' && roomId.startsWith('GROUP_')) {
          // --- GROUP CHAT: kirim notifikasi ke semua user yang relevan ---
          // Jika villageId = 'ALL' (Super Admin), kirim ke SEMUA user aktif lintas desa
          // Jika villageId spesifik, kirim ke user dalam desa tersebut saja
          const whereClause: any = {
            uid: { [Op.ne]: senderUid }, // Jangan kirim notif ke diri sendiri
            status: 'ACTIVE',
          };
          if ((villageId as string) !== 'ALL') {
            whereClause.villageId = villageId;
          }

          const recipients = await User.findAll({ where: whereClause });

          const tokens: string[] = recipients
            .map((user: any) => user.getDataValue('fcmToken'))
            .filter((token: any): token is string => !!token);

          if (tokens.length > 0) {
            for (const token of tokens) {
              await sendChatNotification(
                token,
                senderName,
                `${senderName}: ${message}`,
                senderUid,
                (villageId as string) !== 'ALL' ? (villageId as string) : '', // Jangan kirim 'ALL' ke Flutter
                roomId
              );
            }
          }
        }
      } catch (notifError) {
        console.error('Gagal mengirim notifikasi di background:', notifError);
      }
    });

  } catch (error: any) {
    console.error('Error in sendMessage:', error);
    // Pastikan tidak mengirim respon lagi jika sudah terkirim
    if (!res.headersSent) {
      res.status(500).json({ success: false, error: error.message });
    }
  }
};

export const getChatContacts = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { villageId } = req.params;
    
    // Jika villageId = 'ALL', ambil semua user di sistem (fitur khusus Super Admin)
    const whereClause: any = {};
    
    if (villageId === 'ALL') {
      whereClause.uid = { [Op.ne]: 'SUPER_ADMIN' }; // Jangan tampilkan Super Admin di daftar kontaknya sendiri
    } else {
      whereClause.villageId = villageId;
      // Untuk Flutter, kita HARUS mengirimkan Super Admin (Appsbee Support) agar Flutter mengenalinya di daftar kontak!
      // Karena Flutter butuh data kontak ini saat membuka notifikasi atau chat.
    }

    const users = await User.findAll({
      where: whereClause,
      attributes: ['uid', 'name', 'foto', 'isOnline', 'lastSeen'],
      order: [
        ['isOnline', 'DESC'], // Online di atas
        ['lastSeen', 'DESC'] // Yang paling baru aktif di atas
      ]
    });

    const nowMs = Date.now();
    const staleOnlineUids: string[] = [];

    const formattedUsers = users.map((u: any) => {
      const userJSON = u.toJSON();
      if (userJSON.isOnline) {
        const lastActivity = userJSON.lastSeen ? new Date(userJSON.lastSeen).getTime() : 0;
        if (nowMs - lastActivity > 2 * 60 * 1000) {
          userJSON.isOnline = false;
          staleOnlineUids.push(userJSON.uid);
        }
      }
      return userJSON;
    });

    if (staleOnlineUids.length > 0) {
      User.update({ isOnline: false }, { where: { uid: staleOnlineUids } }).catch(() => {});
    }

    let groups: any[] = [];
    const excludeCitizenGroups =
      req.query.excludeCitizenGroups === '1' || req.query.excludeCitizenGroups === 'true';

    if (villageId === 'ALL') {
      // Grup untuk koordinasi antar admin desa (cocok dengan Flutter: GROUP_ADMINS)
      groups.push({
        uid: 'GROUP_ADMINS',
        name: 'Grup Admin Pusat',
        isGroup: true,
        isOnline: false,
      });

      if (!excludeCitizenGroups) {
        // Super admin bisa melihat semua grup desa jika tidak disembunyikan
        const allVillages = await Village.findAll({
          attributes: ['id', 'name'],
          order: [['name', 'ASC']],
        });
        allVillages.forEach((v: any) => {
          groups.push({
            uid: `GROUP_${v.id}`,
            name: `Grup Warga - ${v.name}`,
            isGroup: true,
            isOnline: false,
          });
        });
      }
    } else if (!excludeCitizenGroups) {
      // Jika di desa tertentu, tampilkan grup RT desa tersebut
      const village: any = await Village.findByPk(villageId as string, { attributes: ['id', 'name'] });
      if (village) {
        groups.push({
          uid: `GROUP_${village.id}`,
          name: `Grup Warga - ${village.name}`,
          isGroup: true,
          isOnline: false,
        });
      }
    }

    // Pastikan SYSTEM_BOT selalu tersedia untuk Super Admin
    const hasSystemBot = formattedUsers.some((u: any) => u.uid === 'SYSTEM_BOT');
    if (!hasSystemBot && villageId === 'ALL') {
      formattedUsers.unshift({
        uid: 'SYSTEM_BOT',
        name: 'Sistem Registrasi',
        foto: 'https://cdn-icons-png.flaticon.com/512/4712/4712109.png',
        isOnline: true,
        lastSeen: new Date().toISOString()
      });
    }

    // Ambil pesan terakhir & jumlah belum dibaca per kontak/grup agar chat terbaru tampil di atas
    const currentUid =
      typeof req.query.uid === 'string' && req.query.uid.trim()
        ? req.query.uid.trim()
        : (req.firebaseUser?.uid || '');

    const lastMsgMap: Record<string, {
      lastMessage: string;
      lastMessageAt: string;
      lastMessageSenderUid: string;
      lastMessageSenderName?: string;
    }> = {};
    const unreadMap: Record<string, number> = {};

    if (currentUid) {
      try {
        // 1. Pesan terakhir & unread untuk chat personal
        const personalSummary: any[] = await sequelize.query(
          `
          SELECT
            CASE WHEN senderUid = :uid THEN receiverUid ELSE senderUid END AS partnerUid,
            MAX(createdAt) AS maxCreatedAt,
            SUM(CASE WHEN receiverUid = :uid AND isRead = 0 AND senderUid != :uid THEN 1 ELSE 0 END) AS unreadCount
          FROM chat_messages
          WHERE (senderUid = :uid OR receiverUid = :uid)
            AND (roomId IS NULL OR roomId NOT LIKE 'GROUP_%')
          GROUP BY partnerUid
          `,
          {
            replacements: { uid: currentUid },
            type: QueryTypes.SELECT,
          }
        );

        const latestPersonalRows: any[] = await sequelize.query(
          `
          SELECT
            CASE WHEN m.senderUid = :uid THEN m.receiverUid ELSE m.senderUid END AS partnerUid,
            m.senderUid,
            m.senderName,
            m.message,
            m.isDeleted,
            m.createdAt
          FROM chat_messages m
          INNER JOIN (
            SELECT
              CASE WHEN senderUid = :uid THEN receiverUid ELSE senderUid END AS partnerUid,
              MAX(createdAt) AS maxCreatedAt
            FROM chat_messages
            WHERE (senderUid = :uid OR receiverUid = :uid)
              AND (roomId IS NULL OR roomId NOT LIKE 'GROUP_%')
            GROUP BY partnerUid
          ) latest
            ON (CASE WHEN m.senderUid = :uid THEN m.receiverUid ELSE m.senderUid END) = latest.partnerUid
           AND m.createdAt = latest.maxCreatedAt
          WHERE (m.senderUid = :uid OR m.receiverUid = :uid)
            AND (m.roomId IS NULL OR m.roomId NOT LIKE 'GROUP_%')
          `,
          {
            replacements: { uid: currentUid },
            type: QueryTypes.SELECT,
          }
        );

        personalSummary.forEach((row: any) => {
          if (row.partnerUid) {
            unreadMap[row.partnerUid] = Number(row.unreadCount) || 0;
          }
        });

        latestPersonalRows.forEach((row: any) => {
          if (row.partnerUid) {
            lastMsgMap[row.partnerUid] = {
              lastMessage: row.isDeleted ? 'Pesan ini telah dihapus' : (row.message || ''),
              lastMessageAt: row.createdAt ? new Date(row.createdAt).toISOString() : '',
              lastMessageSenderUid: row.senderUid || '',
              lastMessageSenderName: row.senderName || '',
            };
          }
        });

        // 2. Pesan terakhir & unread untuk grup yang ditampilkan
        const groupRoomIds = groups.map(g => g.uid).filter(Boolean);
        if (groupRoomIds.length > 0) {
          const latestGroupRows: any[] = await sequelize.query(
            `
            SELECT m.roomId, m.senderUid, m.senderName, m.message, m.isDeleted, m.createdAt
            FROM chat_messages m
            INNER JOIN (
              SELECT roomId, MAX(createdAt) AS maxCreatedAt
              FROM chat_messages
              WHERE roomId IN (:groupRooms)
              GROUP BY roomId
            ) latest ON m.roomId = latest.roomId AND m.createdAt = latest.maxCreatedAt
            WHERE m.roomId IN (:groupRooms)
            `,
            {
              replacements: { groupRooms: groupRoomIds },
              type: QueryTypes.SELECT,
            }
          );

          latestGroupRows.forEach((row: any) => {
            if (row.roomId) {
              const rawText = row.isDeleted ? 'Pesan ini telah dihapus' : (row.message || '');
              const prefix = row.senderName ? `${row.senderName}: ` : '';
              lastMsgMap[row.roomId] = {
                lastMessage: `${prefix}${rawText}`,
                lastMessageAt: row.createdAt ? new Date(row.createdAt).toISOString() : '',
                lastMessageSenderUid: row.senderUid || '',
                lastMessageSenderName: row.senderName || '',
              };
            }
          });

          const readStates = await GroupReadState.findAll({
            where: { userId: currentUid, roomId: groupRoomIds },
          });
          const readStateMap: Record<string, Date> = {};
          readStates.forEach((rs: any) => {
            readStateMap[rs.getDataValue('roomId')] = new Date(rs.getDataValue('lastReadAt'));
          });

          for (const gRoomId of groupRoomIds) {
            const lastReadAt = readStateMap[gRoomId] || new Date(0);
            const cnt = await Message.count({
              where: {
                roomId: gRoomId,
                senderUid: { [Op.ne]: currentUid },
                createdAt: { [Op.gt]: lastReadAt },
              },
            });
            unreadMap[gRoomId] = cnt;
          }
        }
      } catch (metaErr) {
        console.warn('Gagal memuat ringkasan pesan terakhir kontak:', metaErr);
      }
    }

    const enrichContact = (item: any) => {
      const meta = lastMsgMap[item.uid];
      return {
        ...item,
        lastMessage: meta ? meta.lastMessage : null,
        lastMessageAt: meta ? meta.lastMessageAt : null,
        lastMessageSenderUid: meta ? meta.lastMessageSenderUid : null,
        unreadCount: unreadMap[item.uid] || 0,
      };
    };

    const allContacts = [...groups, ...formattedUsers].map(enrichContact);

    // Urutkan: chat terakhir (lastMessageAt terbaru) paling atas
    allContacts.sort((a: any, b: any) => {
      const msgTimeA = a.lastMessageAt ? new Date(a.lastMessageAt).getTime() : 0;
      const msgTimeB = b.lastMessageAt ? new Date(b.lastMessageAt).getTime() : 0;
      if (msgTimeB !== msgTimeA) return msgTimeB - msgTimeA;

      const unreadA = Number(a.unreadCount) || 0;
      const unreadB = Number(b.unreadCount) || 0;
      if (unreadB !== unreadA) return unreadB - unreadA;

      const isPriorityA = (a.uid === 'SYSTEM_BOT' || a.uid === 'GROUP_ADMINS') ? 1 : 0;
      const isPriorityB = (b.uid === 'SYSTEM_BOT' || b.uid === 'GROUP_ADMINS') ? 1 : 0;
      if (isPriorityB !== isPriorityA) return isPriorityB - isPriorityA;

      const onlineA = a.isOnline ? 1 : 0;
      const onlineB = b.isOnline ? 1 : 0;
      if (onlineB !== onlineA) return onlineB - onlineA;

      const seenA = a.lastSeen ? new Date(a.lastSeen).getTime() : 0;
      const seenB = b.lastSeen ? new Date(b.lastSeen).getTime() : 0;
      return seenB - seenA;
    });

    res.json({ success: true, data: allContacts });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getMessages = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { villageId, targetUid } = req.params;
    const { uid, roomId } = req.query;

    if (!uid) {
      res.status(400).json({ success: false, message: 'UID pengguna diperlukan' });
      return;
    }

    let whereClause: any;

    if (roomId && typeof roomId === 'string' && roomId.startsWith('GROUP_')) {
      // Logika untuk mengambil pesan grup
      whereClause = { roomId };
      if (villageId !== 'ALL' && roomId !== 'GROUP_ADMINS') {
        whereClause.villageId = {
          [Op.or]: [villageId, null]
        };
      }
    } else {
      // Logika untuk mengambil pesan personal
      // Cari berdasarkan pasangan senderUid <-> receiverUid saja (tanpa filter roomId)
      // agar kompatibel dengan pesan lama yang mungkin roomId-nya berbeda format
      whereClause = {
        [Op.or]: [
          { senderUid: uid as string, receiverUid: targetUid },
          { senderUid: targetUid, receiverUid: uid as string },
        ],
      };
      if (villageId !== 'ALL') {
        whereClause.villageId = {
          [Op.or]: [villageId, null]
        };
      }
    }

    const messages = await Message.findAll({
      where: whereClause,
      order: [['createdAt', 'DESC'], ['id', 'DESC']],
      limit: 50, // 50 pesan terbaru cukup dan jauh lebih cepat
    });

    res.json({ success: true, data: messages.reverse() });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const updateMessage = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { messageId } = req.params;
    const { message, isDeleted, isEdited } = req.body;
    const firebaseUser = req.firebaseUser;

    const msg = await Message.findByPk(messageId as string);

    if (!msg) {
      res.status(404).json({ success: false, message: 'Pesan tidak ditemukan' });
      return;
    }

    if (msg.getDataValue('senderUid') !== firebaseUser?.uid) {
      res.status(403).json({ success: false, message: 'Anda tidak bisa mengubah pesan ini' });
      return;
    }

    const updateData: any = {};
    if (message) updateData.message = message;
    if (isDeleted !== undefined) updateData.isDeleted = isDeleted;
    if (isEdited !== undefined) updateData.isEdited = isEdited;

    await msg.update(updateData);

    res.json({ success: true, data: msg });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getUnreadCounts = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { uid } = req.query;
    if (!uid || typeof uid !== 'string') {
      res.status(400).json({ success: false, message: 'UID diperlukan' });
      return;
    }

    const counts: Record<string, number> = {};
    const details: any[] = [];

    // 1. Pesan Personal Unread (hanya ambil kolom yang dibutuhkan)
    const unreadPersonalMessages = await Message.findAll({
      where: {
        receiverUid: uid,
        isRead: false,
        senderUid: { [Op.ne]: uid },
      },
      attributes: ['id', 'senderUid', 'senderName', 'roomId', 'message', 'createdAt'],
      order: [['createdAt', 'DESC']],
    });

    const personalGroups: Record<string, any[]> = {};
    unreadPersonalMessages.forEach((msg: any) => {
      const senderUid = msg.getDataValue('senderUid');
      const roomId = msg.getDataValue('roomId');

      // Simpan count berdasarkan senderUid DAN roomId agar kompatibel dengan lookup web dan mobile
      if (senderUid) {
        counts[senderUid] = (counts[senderUid] || 0) + 1;
      }
      if (roomId && roomId !== senderUid) {
        counts[roomId] = (counts[roomId] || 0) + 1;
      }

      const key = roomId || senderUid;
      if (key) {
        if (!personalGroups[key]) {
          personalGroups[key] = [];
        }
        personalGroups[key].push(msg);
      }
    });

    // Ambil info sender untuk personal messages
    const senderUids = Object.keys(personalGroups).map(k => {
      const firstMsg = personalGroups[k][0];
      return firstMsg.getDataValue('senderUid');
    });

    const sendersMap: Record<string, any> = {};
    if (senderUids.length > 0) {
      const senders = await User.findAll({
        where: { uid: senderUids },
        attributes: ['uid', 'name', 'foto', 'photoUrl'],
      });
      senders.forEach((s: any) => {
        sendersMap[s.getDataValue('uid')] = s.toJSON();
      });
    }

    Object.keys(personalGroups).forEach(key => {
      const msgs = personalGroups[key];
      const latestMsg = msgs[0];
      const sUid = latestMsg.getDataValue('senderUid');
      const senderUser = sendersMap[sUid];
      let sName = latestMsg.getDataValue('senderName') || senderUser?.name || 'Warga';
      if (sUid === 'SUPER_ADMIN') {
        sName = 'Appsbee Support (Super Admin)';
      }

      details.push({
        type: 'PERSONAL',
        roomId: latestMsg.getDataValue('roomId') || key,
        senderUid: sUid,
        senderName: sName,
        senderPhoto: senderUser?.foto || senderUser?.photoUrl || '',
        message: latestMsg.getDataValue('message') || 'Pesan baru',
        unreadCount: msgs.length,
        createdAt: latestMsg.getDataValue('createdAt'),
      });
    });

    // 2. Pesan Grup Unread (berdasarkan GroupReadState per user)
    const currentUser = await User.findOne({ where: { uid }, attributes: ['villageId'] });
    const userVillageId = currentUser?.getDataValue('villageId');

    const userGroupRooms: string[] = ['GROUP_ADMINS'];
    if (userVillageId) {
      userGroupRooms.push(`GROUP_${userVillageId}`);
    }

    const readStates = await GroupReadState.findAll({
      where: {
        userId: uid,
        roomId: userGroupRooms,
      },
    });

    const readStateMap: Record<string, Date> = {};
    readStates.forEach((rs: any) => {
      readStateMap[rs.getDataValue('roomId')] = new Date(rs.getDataValue('lastReadAt'));
    });

    const { Village } = require('../models');
    let villageName = '';
    if (userVillageId) {
      const v = await Village.findByPk(userVillageId);
      if (v) villageName = v.name;
    }

    for (const roomId of userGroupRooms) {
      const lastReadAt = readStateMap[roomId] || new Date(0);
      
      const unreadGroupMsgs = await Message.findAll({
        where: {
          roomId,
          senderUid: { [Op.ne]: uid },
          createdAt: { [Op.gt]: lastReadAt },
        },
        order: [['createdAt', 'DESC']],
      });

      if (unreadGroupMsgs.length > 0) {
        counts[roomId] = unreadGroupMsgs.length;
        const latestMsg = unreadGroupMsgs[0];
        const groupDisplayName = roomId === 'GROUP_ADMINS'
          ? 'Grup Admin Pusat'
          : (villageName ? `Grup Warga - ${villageName}` : 'Grup Warga RT');
        const lastSender = latestMsg.getDataValue('senderName') || 'Warga';

        details.push({
          type: 'GROUP',
          roomId,
          senderUid: latestMsg.getDataValue('senderUid'),
          senderName: groupDisplayName,
          lastSenderName: lastSender,
          message: `${lastSender}: ${latestMsg.getDataValue('message') || ''}`,
          unreadCount: unreadGroupMsgs.length,
          createdAt: latestMsg.getDataValue('createdAt'),
        });
      }
    }

    // Urutkan details dari yang paling baru
    details.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    res.json({
      success: true,
      data: counts,
      details,
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const markMessagesRead = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { uid, roomId, senderUid } = req.body;

    if (!uid) {
      res.status(400).json({ success: false, message: 'UID diperlukan' });
      return;
    }

    if (roomId && typeof roomId === 'string' && roomId.startsWith('GROUP_')) {
      // Group chat: perbarui lastReadAt khusus untuk user ini di room ini
      const id = `grs_${uid}_${roomId}`;
      await GroupReadState.upsert({
        id,
        userId: uid,
        roomId,
        lastReadAt: new Date(),
      });
      res.json({ success: true, message: 'Pesan grup ditandai terbaca' });
      return;
    }

    // Personal chat: tandai pesan dari senderUid yang ditujukan ke receiverUid (uid)
    if (senderUid) {
      await Message.update(
        { isRead: true },
        { where: { senderUid, receiverUid: uid, isRead: false } }
      );
    } else if (roomId) {
      await Message.update(
        { isRead: true },
        { where: { roomId, senderUid: { [Op.ne]: uid }, isRead: false } }
      );
    }

    res.json({ success: true, message: 'Pesan ditandai terbaca' });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const testVillageNotification = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { notifyAdminPusatNewVillage } = require('../utils/notificationHelper');
    const randomCode = Math.floor(10000 + Math.random() * 90000).toString();
    const body = (req.body && typeof req.body === 'object') ? req.body : {};
    await notifyAdminPusatNewVillage({
      villageId: `test_village_${Date.now()}`,
      villageName: body.villageName || 'Desa Mandiri Uji Coba',
      uniqueCode: body.uniqueCode || randomCode,
      address: body.address || 'Jl. Melati No. 12, RT 03 / RW 01',
      registrantUid: body.registrantUid || req.firebaseUser?.uid || null,
      registrantName: body.registrantName || 'Bpk. Hendra Saputra',
      registrantPhone: body.registrantPhone || '081234567890',
      registrantEmail: body.registrantEmail || 'hendra.desa@jimpitan.id'
    });
    const partnerUid = 'SYSTEM_BOT';
    res.json({ 
      success: true, 
      message: 'Notifikasi pendaftaran desa berhasil dikirim ke Chat Personal Super Admin dari Sistem',
      data: { partnerUid }
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};