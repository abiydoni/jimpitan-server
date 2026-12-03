import { Request, Response } from 'express';
import { Op } from 'sequelize';
import { 
  Village, User, Menu, Slide, Role, UserRole, Tariff, sequelize, 
  SubscriptionPlan, VillageSubscription, ChatMessage, DuesJournal, JimpitanHistory,
  GroupReadState, Schedule, Exemption, InventoryItem, InventoryLoan, Invoice, WaBlastHistory,
  ActivityLog
} from '../models';
import { v4 as uuidv4 } from 'uuid';
import { addJakartaMonths } from '../utils/jakartaTime';
import { notifyAdminPusatNewVillage } from '../utils/notificationHelper';
import { logActivity } from '../utils/activityLogger';
import { AuthRequest, isSuperAdminUser } from '../middlewares/authMiddleware';

// Villages
export const getVillages = async (req: Request, res: Response): Promise<void> => {
  try {
    const villages = await Village.findAll();
    res.json({ success: true, data: villages });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getVillageById = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const village = await Village.findByPk(id as string, {
      include: [
        {
          model: VillageSubscription,
          as: 'subscriptions',
          required: false
        }
      ]
    });
    if (!village) {
      res.status(404).json({ success: false, message: 'Village not found' });
      return;
    }
    res.json({ success: true, data: village });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const generateDefaultVillageConfig = async (existingConfig?: any) => {
  const forbiddenForAdminDesa = ['villages', 'menu_master'];
  const wargaMenus = ['scan', 'history', 'chat', 'home', 'profile', 'inventory', 'announcements', 'emergency', 'citizen_services', 'settings', 'help', 'about'];
  
  const standardMenuIds = [
    'scan', 'history', 'report', 'chat', 'villages', 'menus', 'menu_master',
    'home', 'profile', 'users', 'manage_roles', 'jadwal', 'tariffs', 'inventory',
    'announcements', 'emergency', 'citizen_services',
    'iuran', 'journals', 'slides', 'exemptions', 'settings', 'help', 'about',
    'scan_manual', 'setor_jimpitan'
  ];

  const dbMenus = await Menu.findAll();
  const allMenuIds = new Set<string>(standardMenuIds);
  dbMenus.forEach((m: any) => {
    if (m && m.id) allMenuIds.add(m.id);
  });

  const menuPermissions: any = existingConfig?.menuPermissions ? JSON.parse(JSON.stringify(existingConfig.menuPermissions)) : {};
  
  allMenuIds.forEach((menuId) => {
    if (!menuPermissions[menuId]) {
      menuPermissions[menuId] = {};
    }
    if (!menuPermissions[menuId]['SUPER_ADMIN']) {
      menuPermissions[menuId]['SUPER_ADMIN'] = { view: true, create: true, edit: true, delete: true };
    }
    if (!menuPermissions[menuId]['ADMIN_DESA'] && !forbiddenForAdminDesa.includes(menuId)) {
      menuPermissions[menuId]['ADMIN_DESA'] = { view: true, create: true, edit: true, delete: true };
    }
    if (!menuPermissions[menuId]['WARGA'] && wargaMenus.includes(menuId)) {
      menuPermissions[menuId]['WARGA'] = { view: true, create: false, edit: false, delete: false };
    }
  });

  return {
    roles: existingConfig?.roles || ['ADMIN_DESA', 'WARGA'],
    currency: existingConfig?.currency || 'IDR',
    timezone: existingConfig?.timezone || 'Asia/Jakarta',
    tariffPermissions: existingConfig?.tariffPermissions || {},
    ...existingConfig,
    menuPermissions
  };
};

export const generateResidentUniqueCode = async (transaction?: any): Promise<string> => {
  const chars = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  let isUnique = false;
  let code = '';
  
  while (!isUnique) {
    let suffix = '';
    for (let i = 0; i < 7; i++) {
      suffix += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    code = `JMP${suffix}`;
    
    const existing = await User.findOne({
      where: { uniqueCode: code },
      transaction
    });
    if (!existing) {
      isUnique = true;
    }
  }
  return code;
};

export const createVillage = async (req: Request, res: Response): Promise<void> => {
  try {
    const id = req.body.id || `village_${uuidv4().substring(0, 8)}`;
    const config = await generateDefaultVillageConfig(req.body.config);
    const village = await Village.create({
      ...req.body,
      id,
      config
    });

    // Kirim notifikasi otomatis ke Chat Admin Pusat
    notifyAdminPusatNewVillage({
      villageId: id,
      villageName: village.getDataValue('name') || req.body.name || 'Desa Baru',
      uniqueCode: village.getDataValue('uniqueCode') || req.body.uniqueCode || '-',
      address: village.getDataValue('address') || req.body.address || '-',
      registrantName: 'Admin Web',
      registrantPhone: req.body.contactInfo || null
    }).catch(err => console.error('Error notifying admin pusat in createVillage:', err));

    res.json({ success: true, data: village });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const updateVillage = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const village = await Village.findByPk(id as string);
    if (!village) {
      res.status(404).json({ success: false, message: 'Village not found' });
      return;
    }
    
    // Untuk config, kita harus parse jika dikirim sebagai JSON string, atau terima as object
    // Karena Sequelize JSON/JSONB otomatis parsing, kita bisa langsung update
    await village.update(req.body);
    res.json({ success: true, data: village });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const deleteVillage = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const village = await Village.findByPk(id as string);
    if (!village) {
      res.status(404).json({ success: false, message: 'Village not found' });
      return;
    }

    const villageUniqueCode = (village as any).uniqueCode;

    // Cari semua UID user yang terikat ke desa ini (baik via villageId maupun uniqueCode)
    const villageUsers = await User.findAll({
      where: {
        [Op.or]: [
          { villageId: id },
          ...(villageUniqueCode ? [{ uniqueCode: villageUniqueCode }] : [])
        ]
      },
      attributes: ['uid']
    });
    const userUids = villageUsers.map((u: any) => u.uid).filter(Boolean);

    await sequelize.transaction(async (t) => {
      // 1. Group Read States
      await GroupReadState.destroy({
        where: {
          [Op.or]: [
            { roomId: `GROUP_${id}` },
            ...(userUids.length > 0 ? [{ userId: { [Op.in]: userUids } }] : [])
          ]
        },
        transaction: t
      });

      // 2. Chat Messages
      await ChatMessage.destroy({
        where: {
          [Op.or]: [
            { villageId: id },
            { roomId: `GROUP_${id}` },
            ...(userUids.length > 0 ? [
              { senderUid: { [Op.in]: userUids } },
              { receiverUid: { [Op.in]: userUids } }
            ] : [])
          ]
        },
        transaction: t
      });

      // 3. Jimpitan History
      await JimpitanHistory.destroy({ where: { villageId: id }, transaction: t });

      // 4. Dues Journal
      await DuesJournal.destroy({ where: { villageId: id }, transaction: t });

      // 5. Inventory Loans & Items
      await InventoryLoan.destroy({ where: { villageId: id }, transaction: t });
      await InventoryItem.destroy({ where: { villageId: id }, transaction: t });

      // 6. Exemptions & Tariffs
      await Exemption.destroy({ where: { villageId: id }, transaction: t });
      await Tariff.destroy({ where: { villageId: id }, transaction: t });

      // 7. Schedules
      await Schedule.destroy({ where: { villageId: id }, transaction: t });

      // 8. Slides
      await Slide.destroy({ where: { villageId: id }, transaction: t });

      // 9. Menus
      await Menu.destroy({ where: { villageId: id }, transaction: t });

      // 10. Roles
      await Role.destroy({
        where: {
          [Op.or]: [
            { villageId: id },
            ...(userUids.length > 0 ? [{ userId: { [Op.in]: userUids } }] : [])
          ]
        },
        transaction: t
      });

      // 11. SaaS Invoices & Village Subscriptions
      await Invoice.destroy({ where: { villageId: id }, transaction: t });
      await VillageSubscription.destroy({ where: { villageId: id }, transaction: t });

      // 12. WA Blast History
      await WaBlastHistory.destroy({ where: { villageId: id }, transaction: t });

      // 13. Users
      await User.destroy({
        where: {
          [Op.or]: [
            { villageId: id },
            ...(villageUniqueCode ? [{ uniqueCode: villageUniqueCode }] : [])
          ]
        },
        transaction: t
      });

      // 14. Village
      await village.destroy({ transaction: t });
    });

    res.json({ success: true, message: 'Village and all associated data deleted successfully' });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const notifyVillageManual = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const village = await Village.findByPk(id as string);
    if (!village) {
      res.status(404).json({ success: false, message: 'Desa tidak ditemukan' });
      return;
    }

    // Cari admin desa yang terdaftar untuk desa ini
    const adminRole = await Role.findOne({
      where: {
        villageId: id,
        name: 'ADMIN_DESA',
        userId: { [Op.ne]: null }
      }
    });

    let registrantUser: any = null;
    if (adminRole && adminRole.getDataValue('userId')) {
      registrantUser = await User.findByPk(adminRole.getDataValue('userId'));
    }
    if (!registrantUser) {
      registrantUser = await User.findOne({ where: { villageId: id } });
    }

    await notifyAdminPusatNewVillage({
      villageId: id as string,
      villageName: village.getDataValue('name'),
      uniqueCode: village.getDataValue('uniqueCode'),
      address: village.getDataValue('address'),
      registrantUid: registrantUser ? registrantUser.getDataValue('uid') : null,
      registrantName: registrantUser ? registrantUser.getDataValue('name') : 'Admin Desa',
      registrantPhone: registrantUser ? (registrantUser.getDataValue('phoneNumber') || registrantUser.getDataValue('phone')) : null,
      registrantEmail: registrantUser ? registrantUser.getDataValue('email') : null
    });

    res.json({
      success: true,
      message: `Notifikasi chat pendaftaran desa "${village.getDataValue('name')}" berhasil dikirim!`,
      data: {
        villageName: village.getDataValue('name'),
        uniqueCode: village.getDataValue('uniqueCode'),
        registrantName: registrantUser ? registrantUser.getDataValue('name') : 'Admin Desa'
      }
    });
  } catch (error: any) {
    console.error('Error in notifyVillageManual:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const registerVillage = async (req: Request, res: Response): Promise<void> => {
  const transaction = await sequelize.transaction();
  try {
    const { uid, name, email, photoUrl, villageName, address, rtRw, noKK, nik, phone, phoneNumber } = req.body;

    const finalPhone = (phone || phoneNumber) ? String(phone || phoneNumber).trim() : null;
    const finalNoKK = noKK ? String(noKK).trim() : null;
    const finalNik = nik ? String(nik).trim() : null;
    const finalVillageName = villageName ? String(villageName).trim() : null;
    const finalAddress = address ? String(address).trim() : null;
    const finalRtRw = rtRw ? String(rtRw).trim() : null;

    if (!uid || !finalVillageName || !finalAddress || !finalRtRw || !finalNoKK || !finalNik || !finalPhone) {
      await transaction.rollback();
      res.status(400).json({ 
        success: false, 
        message: 'Seluruh data wajib diisi lengkap (Nama Desa, Alamat, RT/RW, No KK, NIK, dan Nomor HP/WhatsApp).' 
      });
      return;
    }

    // Cek apakah akun ini sudah aktif di desa lain
    const existingUser = await User.findByPk(uid, { transaction });
    if (existingUser && existingUser.getDataValue('villageId') && existingUser.getDataValue('status') === 'ACTIVE') {
      await transaction.rollback();
      res.status(400).json({
        success: false,
        message: 'Akun Google ini sudah terdaftar sebagai warga/admin di desa lain. Silakan gunakan akun lain untuk membuat desa baru.'
      });
      return;
    }

    // Cek apakah NIK sudah digunakan di database
    const existingUserWithNik = await User.findOne({
      where: {
        nik: finalNik,
        uid: { [Op.ne]: uid }
      },
      transaction
    });

    if (existingUserWithNik) {
      await transaction.rollback();
      res.status(400).json({
        success: false,
        message: 'NIK tersebut sudah terdaftar di sistem. Silakan periksa kembali atau gunakan NIK Anda yang benar.'
      });
      return;
    }

    // Cek apakah No KK sudah terdaftar di database
    const existingUserWithNoKK = await User.findOne({
      where: {
        noKK: finalNoKK,
        uid: { [Op.ne]: uid }
      },
      transaction
    });

    if (existingUserWithNoKK) {
      await transaction.rollback();
      res.status(400).json({
        success: false,
        message: 'Nomor Kartu Keluarga (KK) tersebut sudah terdaftar di sistem. Silakan periksa kembali atau gunakan Nomor KK Anda yang benar.'
      });
      return;
    }

    // 1. Generate random 5 digit code (Hanya Angka)
    const chars = '0123456789';
    let villageCode = '';
    for (let i = 0; i < 5; i++) {
      villageCode += chars.charAt(Math.floor(Math.random() * chars.length));
    }

    const config = await generateDefaultVillageConfig();
    const villageId = `village_${uuidv4().substring(0, 8)}`;

    const fullAddress = ((address || '').toString().trim() + (rtRw ? ` - RT/RW ${rtRw}` : '')).trim();

    // 2. Create new village document
    const village = await Village.create({
      id: villageId,
      name: villageName,
      address: fullAddress,
      uniqueCode: villageCode,
      config
    }, { transaction });

    const sanitizedEmail = (typeof email === 'string' && email.trim().length > 0)
      ? email.trim()
      : null;

    const generatedFamilyId = `FAM-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const generatedUniqueCode = await generateResidentUniqueCode(transaction);

    // 3. Setup user as ADMIN and Family Head for the new village
    const [user, created] = await User.findOrCreate({
      where: { uid },
      defaults: {
        uid,
        name: name || 'Admin Desa',
        email: sanitizedEmail,
        photoUrl: photoUrl || '',
        noKK: noKK ? String(noKK).trim() : null,
        nik: nik ? String(nik).trim() : null,
        phoneNumber: finalPhone,
        alamat: fullAddress || null,
        familyId: generatedFamilyId,
        uniqueCode: generatedUniqueCode,
        statusHubungan: 'KEPALA_KELUARGA',
        status: 'ACTIVE',
        villageId
      },
      transaction
    });

    if (!created) {
      await user.update({
        status: 'ACTIVE',
        villageId,
        familyId: user.getDataValue('familyId') || generatedFamilyId,
        uniqueCode: user.getDataValue('uniqueCode') || generatedUniqueCode,
        statusHubungan: user.getDataValue('statusHubungan') || 'KEPALA_KELUARGA',
        alamat: user.getDataValue('alamat') || fullAddress || null,
        ...(name ? { name } : {}),
        ...(sanitizedEmail ? { email: sanitizedEmail } : {}),
        ...(noKK ? { noKK: String(noKK).trim() } : {}),
        ...(nik ? { nik: String(nik).trim() } : {}),
        ...(finalPhone ? { phoneNumber: finalPhone } : {})
      }, { transaction });
    }

    // Assign Role ADMIN_DESA and WARGA for this user
    await Role.destroy({ where: { userId: uid }, transaction });
    await Role.create({
      id: `role_${uid}_ADMIN_DESA_${Date.now()}`,
      name: 'ADMIN_DESA',
      userId: uid,
      villageId
    }, { transaction });
    await Role.create({
      id: `role_${uid}_WARGA_${Date.now() + 1}`,
      name: 'WARGA',
      userId: uid,
      villageId
    }, { transaction });

    // Create Master Role ADMIN_DESA (so it exists globally for this village)
    await Role.create({
      id: `role_master_${villageId}_ADMIN_DESA_${Date.now()}`,
      name: 'ADMIN_DESA',
      userId: null,
      villageId
    }, { transaction });

    // Create Master Role WARGA
    await Role.create({
      id: `role_master_${villageId}_WARGA_${Date.now()}`,
      name: 'WARGA',
      userId: null,
      villageId
    }, { transaction });

    // 4. Setup default Jimpitan tariff
    await Tariff.create({
      id: `${villageId}_jimpitan`,
      name: 'Jimpitan Default',
      amount: 500,
      type: 'Harian',
      isActive: true,
      villageId
    }, { transaction });

    // 5. Setup default BILL slide
    await Slide.create({
      id: `${villageId}_bill`,
      title: 'Tagihan',
      subtitle: 'Bulan Ini',
      type: 'BILL',
      status: 'Belum Lunas',
      textColor: '#FFFFFF',
      value: 'Lihat Detail',
      villageId
    }, { transaction });

    // 6. Setup 1-Month Free Trial Subscription
    let plan = await SubscriptionPlan.findOne({ where: { name: 'Free Trial' }, transaction });
    if (!plan) {
      plan = await SubscriptionPlan.create({
        name: 'Free Trial',
        basePrice: 0,
        pricePerKk: 0,
        durationMonths: 1,
        durationUnit: 'MONTHLY'
      }, { transaction });
    }
    
    await VillageSubscription.create({
      villageId,
      planId: (plan as any).id,
      status: 'ACTIVE',
      startDate: new Date(),
      endDate: addJakartaMonths(new Date(), 1), // 1 month free trial
      autoRenew: false
    }, { transaction });

    await transaction.commit();

    logActivity({
      villageId,
      userId: uid,
      userName: name || 'Admin Desa',
      userEmail: sanitizedEmail,
      userRole: 'ADMIN_DESA',
      action: 'REGISTER_VILLAGE',
      targetId: villageId,
      targetName: villageName,
      description: `Admin "${name || 'Admin Desa'}" mendaftarkan desa baru "${villageName}" (Kode: ${villageCode})`,
      details: { villageId, villageCode, fullAddress, phone: finalPhone, email: sanitizedEmail },
      req,
    });

    // Kirim notifikasi otomatis ke Chat Admin Pusat & Pendaftar Desa Baru
    notifyAdminPusatNewVillage({
      villageId,
      villageName: villageName || 'Desa Baru',
      uniqueCode: villageCode,
      address: fullAddress || '-',
      registrantUid: uid,
      registrantName: name || 'Admin Desa',
      registrantPhone: finalPhone || null,
      registrantEmail: sanitizedEmail || null
    }).catch(err => console.error('Error notifying admin pusat in registerVillage:', err));

    res.status(201).json({ success: true, message: 'Village registered successfully', data: { villageId, villageCode } });
  } catch (error: any) {
    await transaction.rollback();
    res.status(500).json({ success: false, message: error.message });
  }
};

// Users
export const getUsers = async (req: Request, res: Response): Promise<void> => {
  try {
    const { villageId, status } = req.query;
    const whereClause: any = {};
    if (villageId) whereClause.villageId = villageId;
    if (status) whereClause.status = status;

    const roleWhereClause: any = {};
    if (villageId) roleWhereClause.villageId = villageId;
    
    const users = await User.findAll({ 
      where: whereClause,
      include: [{
        model: Role,
        as: 'roles',
        attributes: ['id', 'name', 'villageId'],
        where: roleWhereClause,
        required: false
      }]
    });

    // Auto-heal missing uniqueCode, familyId, or alamat for users in this village
    let villageAddress: string | null = null;
    for (const u of users) {
      let changed = false;
      const updateData: any = {};
      if (u.getDataValue('villageId') && (!u.getDataValue('uniqueCode') || u.getDataValue('uniqueCode') === '')) {
        const generatedCode = await generateResidentUniqueCode();
        updateData.uniqueCode = generatedCode;
        u.setDataValue('uniqueCode', generatedCode);
        changed = true;
      }
      if (u.getDataValue('villageId') && (!u.getDataValue('familyId') || u.getDataValue('familyId') === '')) {
        const generatedFamId = `FAM-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
        updateData.familyId = generatedFamId;
        updateData.statusHubungan = u.getDataValue('statusHubungan') || 'KEPALA_KELUARGA';
        u.setDataValue('familyId', generatedFamId);
        u.setDataValue('statusHubungan', updateData.statusHubungan);
        changed = true;
      }
      if (u.getDataValue('villageId') && (!u.getDataValue('alamat') || u.getDataValue('alamat') === '')) {
        if (!villageAddress) {
          const v = await Village.findByPk(u.getDataValue('villageId'));
          villageAddress = v?.getDataValue('address') || '';
        }
        if (villageAddress) {
          updateData.alamat = villageAddress;
          u.setDataValue('alamat', villageAddress);
          changed = true;
        }
      }
      if (changed) {
        await u.update(updateData);
      }
    }

    const nowMs = Date.now();
    const staleOnlineUids: string[] = [];

    const formattedUsers = users.map((u: any) => {
      const userJSON = u.toJSON();
      if (userJSON.roles) {
        userJSON.roles = userJSON.roles.map((r: any) => r.name).filter((val: any, idx: number, arr: any[]) => arr.indexOf(val) === idx);
      }

      // Validasi status online: jika isOnline true tapi lastSeen/updatedAt > 2 menit lalu, anggap offline
      if (userJSON.isOnline) {
        const lastActivity = userJSON.lastSeen ? new Date(userJSON.lastSeen).getTime() : (userJSON.updatedAt ? new Date(userJSON.updatedAt).getTime() : 0);
        if (nowMs - lastActivity > 2 * 60 * 1000) {
          userJSON.isOnline = false;
          staleOnlineUids.push(userJSON.uid);
        }
      }

      if (!userJSON.familyId && userJSON.villageId) {
        userJSON.familyId = userJSON.uid;
      }

      return userJSON;
    });

    if (staleOnlineUids.length > 0) {
      User.update({ isOnline: false }, { where: { uid: staleOnlineUids } }).catch(() => {});
    }

    res.json({ success: true, data: formattedUsers });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const deleteUserFamily = async (req: Request, res: Response): Promise<void> => {
  try {
    const { familyId } = req.params;
    const villageId = req.body?.villageId || req.query?.villageId;
    const noKK = req.body?.noKK || req.query?.noKK;

    // 1. Cari data awal untuk mendeteksi nomor KK dan familyId yang berelasi
    const initialUsers = await User.findAll({
      where: {
        [Op.or]: [
          { familyId },
          { uid: familyId },
          ...(noKK ? [{ noKK: (noKK as string).trim() }] : [])
        ],
        ...(villageId ? { villageId } : {})
      }
    });

    if (initialUsers.length === 0) {
      res.status(404).json({ success: false, message: 'Data keluarga tidak ditemukan atau bukan milik desa ini' });
      return;
    }

    const foundUids = new Set<string>();
    const foundFamilyIds = new Set<string>();
    const foundNoKKs = new Set<string>();

    initialUsers.forEach((u: any) => {
      const uid = u.getDataValue('uid');
      const famId = u.getDataValue('familyId');
      const kk = u.getDataValue('noKK');
      if (uid) foundUids.add(uid);
      if (famId && famId.trim().length > 0) foundFamilyIds.add(famId.trim());
      if (kk && kk.trim().length > 3) foundNoKKs.add(kk.trim());
    });

    const orConditions: any[] = [
      { uid: Array.from(foundUids) },
      ...(foundFamilyIds.size > 0 ? [{ familyId: Array.from(foundFamilyIds) }] : []),
      ...(foundNoKKs.size > 0 ? [{ noKK: Array.from(foundNoKKs) }] : [])
    ];

    const targetVillageId = villageId || initialUsers[0]?.getDataValue('villageId');
    const whereClause: any = {
      [Op.or]: orConditions,
      ...(targetVillageId ? { villageId: targetVillageId } : {})
    };

    const toDelete = await User.findAll({ where: whereClause });
    console.log(`[deleteUserFamily] Menghapus ${toDelete.length} user (familyId=${familyId}, villageId=${targetVillageId}): ${toDelete.map((u: any) => `${u.getDataValue('uid')}(${u.getDataValue('name')})`).join(', ')}`);

    const deletedUids = toDelete.map((u: any) => u.getDataValue('uid'));
    const deletedNames = toDelete.map((u: any) => u.getDataValue('name')).join(', ');
    if (deletedUids.length > 0) {
      await Role.destroy({ where: { userId: deletedUids } });
    }

    await User.destroy({ where: whereClause });

    logActivity({
      villageId: String(targetVillageId || ''),
      action: 'DELETE_FAMILY',
      targetId: String(familyId || ''),
      targetName: deletedNames || String(familyId || ''),
      description: `Penghapusan data keluarga (familyId: ${familyId}, noKK: ${noKK || '-'}) berisi ${toDelete.length} warga: ${deletedNames}`,
      details: { familyId, noKK, deletedUids, villageId: targetVillageId },
      req,
    });

    const firebaseService = require('../services/firebaseService');
    try {
      firebaseService.sendSyncNotification(targetVillageId || 'all', 'REFRESH_USERS');
    } catch (e) {
      console.error('Failed to send sync notification:', e);
    }
    res.json({ success: true, message: 'Family or user deleted' });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const moveUserFamily = async (req: Request, res: Response): Promise<void> => {
  const transaction = await sequelize.transaction();
  try {
    const { uid } = req.params;
    const { 
      action, // 'JOIN_EXISTING' or 'SPLIT_NEW'
      targetFamilyId,
      targetUid,
      statusHubungan,
      newNoKK,
      newAddress,
      newUniqueCode,
      villageId
    } = req.body;

    const user = await User.findByPk(uid as string, { transaction });
    if (!user) {
      await transaction.rollback();
      res.status(404).json({ success: false, message: 'Warga tidak ditemukan' });
      return;
    }

    const currentVillageId = villageId || user.getDataValue('villageId');

    if (action === 'JOIN_EXISTING') {
      const targetQuery = targetFamilyId || targetUid;
      if (!targetQuery) {
        await transaction.rollback();
        res.status(400).json({ success: false, message: 'Target KK tujuan tidak ditentukan' });
        return;
      }

      const targetUser = await User.findOne({
        where: {
          [Op.or]: [
            { familyId: targetQuery },
            { uid: targetQuery }
          ],
          ...(currentVillageId ? { villageId: currentVillageId } : {})
        },
        transaction
      });

      if (!targetUser) {
        await transaction.rollback();
        res.status(404).json({ success: false, message: 'KK tujuan tidak ditemukan' });
        return;
      }

      const finalFamilyId = targetUser.getDataValue('familyId') || targetUser.getDataValue('uid');
      const finalNoKK = targetUser.getDataValue('noKK') || '';
      const finalAlamat = targetUser.getDataValue('alamat') || targetUser.getDataValue('address') || '';
      const finalUniqueCode = targetUser.getDataValue('uniqueCode') || '';

      await user.update({
        familyId: finalFamilyId,
        noKK: finalNoKK,
        alamat: finalAlamat,
        uniqueCode: finalUniqueCode,
        statusHubungan: statusHubungan || 'Anggota Keluarga'
      }, { transaction });

    } else if (action === 'SPLIT_NEW') {
      const newFamilyId = `FAM-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
      
      let finalCode = newUniqueCode ? newUniqueCode.trim().toUpperCase() : '';
      if (!finalCode) {
        finalCode = await generateResidentUniqueCode(transaction);
      } else {
        const existingWithCode = await User.findOne({
          where: {
            uniqueCode: finalCode,
            uid: { [Op.ne]: uid }
          },
          transaction
        });
        if (existingWithCode) {
          await transaction.rollback();
          res.status(400).json({
            success: false,
            message: `Kode unik ${finalCode} sudah digunakan oleh warga lain.`
          });
          return;
        }
      }

      await user.update({
        familyId: newFamilyId,
        noKK: newNoKK ? newNoKK.trim() : (user.getDataValue('noKK') || ''),
        alamat: newAddress ? newAddress.trim() : (user.getDataValue('alamat') || user.getDataValue('address') || ''),
        uniqueCode: finalCode,
        statusHubungan: statusHubungan || 'Kepala Keluarga'
      }, { transaction });
    } else {
      await transaction.rollback();
      res.status(400).json({ success: false, message: 'Aksi pindah KK tidak valid' });
      return;
    }

    await transaction.commit();

    try {
      const firebaseService = require('../services/firebaseService');
      firebaseService.sendSyncNotification(currentVillageId || 'all', 'REFRESH_USERS');
    } catch (e) {
      console.error('Failed to send sync notification:', e);
    }

    res.json({ success: true, message: 'Berhasil memproses mutasi / pindah KK warga' });
  } catch (error: any) {
    await transaction.rollback();
    res.status(500).json({ success: false, message: error.message });
  }
};

export const saveUserFamily = async (req: Request, res: Response): Promise<void> => {
  const transaction = await sequelize.transaction();
  try {
    const { familyId, uniqueCode, villageId, noKK, alamat, address, phone, phoneNumber, familyMembers, deletedDocIds } = req.body;
    
    // Process deletes
    if (deletedDocIds && Array.isArray(deletedDocIds) && deletedDocIds.length > 0) {
      const validDeletes = deletedDocIds.filter(Boolean);
      if (validDeletes.length > 0) {
        // SECURITY FIX: Pastikan hanya hapus user yang memang milik villageId yang sama
        // Mencegah penghapusan warga dari desa lain jika ada bug di sisi klien (Flutter)
        const deleteWhere: any = { uid: validDeletes };
        if (villageId) {
          deleteWhere.villageId = villageId;
        }
        const toDelete = await User.findAll({ where: deleteWhere, transaction });
        console.log(`[saveUserFamily] Akan menghapus ${toDelete.length} user: ${toDelete.map((u: any) => u.getDataValue('uid')).join(', ')}`);
        if (toDelete.length > 0) {
          await User.destroy({ where: deleteWhere, transaction });
        }
      }
    }

    const familyNoKK = (noKK ?? '').toString().trim();
    const familyAlamat = alamat ?? address ?? '';
    const familyPhone = phone ?? phoneNumber ?? '';

    // Cari apakah sudah ada familyId di desa ini yang menggunakan noKK yang sama agar otomatis bergabung
    let resolvedFamilyId = familyId;
    let resolvedUniqueCode = uniqueCode;
    if (familyNoKK && familyNoKK.length >= 4) {
      const existingKkUser = await User.findOne({
        where: {
          noKK: familyNoKK,
          ...(villageId ? { villageId } : {})
        },
        transaction
      });
      if (existingKkUser) {
        if (existingKkUser.getDataValue('familyId')) {
          resolvedFamilyId = existingKkUser.getDataValue('familyId');
        }
        if (existingKkUser.getDataValue('uniqueCode')) {
          resolvedUniqueCode = existingKkUser.getDataValue('uniqueCode');
        }
      }
    }

    // Process upserts
    if (Array.isArray(familyMembers)) {
      for (const member of familyMembers) {
        const { docId, uid, id, _docId, roles, email, ...userData } = member;

        const targetDocId = (docId || uid || id || _docId || '').toString().trim() ||
          (`${Date.now()}_${Math.floor(Math.random() * 1000)}`);

        const memberName = (member.name || member.namaLengkap || member.nama || '').toString().trim();
        const memberNoKK = (member.noKK || familyNoKK || '').toString().trim();
        const memberAlamat = (member.alamat || member.address || familyAlamat || '').toString().trim();
        const memberPhone = (member.phoneNumber || member.phone || familyPhone || '').toString().trim();

        let rawEmail = (typeof email === 'string') ? email.trim() : '';
        if (rawEmail === '-' || rawEmail.toLowerCase() === 'kosong' || rawEmail === '.' || rawEmail === 'null') {
          rawEmail = '';
        }

        // Sanitize email: convert invalid email or empty string to null so MySQL unique index won't fail
        let sanitizedEmail = (rawEmail.length > 0 && rawEmail.includes('@'))
          ? rawEmail
          : null;

        // Cegah crash jika email sudah digunakan oleh user lain (dengan uid berbeda)
        if (sanitizedEmail) {
          const existingUserWithEmail = await User.findOne({
            where: {
              email: sanitizedEmail,
              uid: { [Op.ne]: targetDocId }
            },
            transaction
          });
          if (existingUserWithEmail) {
            // Email sudah dipakai oleh user lain, abaikan penimpaan email agar transaksi tidak crash
            sanitizedEmail = null;
          }
        }

        const sanitizedMemberData = {
          ...userData,
          name: memberName,
          email: sanitizedEmail,
          noKK: memberNoKK,
          alamat: memberAlamat,
          phoneNumber: memberPhone,
        };

        const targetFamilyId = resolvedFamilyId || targetDocId;
        const finalResidentCode = resolvedUniqueCode || uniqueCode || await generateResidentUniqueCode(transaction);

        const [user, created] = await User.findOrCreate({
          where: { uid: targetDocId },
          defaults: {
            uid: targetDocId,
            familyId: targetFamilyId,
            uniqueCode: finalResidentCode,
            villageId: villageId || '',
            status: 'ACTIVE',
            ...sanitizedMemberData
          },
          transaction
        });

        if (!created) {
          await user.update({
            familyId: targetFamilyId,
            uniqueCode: user.getDataValue('uniqueCode') || finalResidentCode,
            villageId: villageId || user.getDataValue('villageId'),
            status: 'ACTIVE',
            ...sanitizedMemberData
          }, { transaction });
        }

        if (userData.createdAt) {
          (user as any).setDataValue('createdAt', new Date(userData.createdAt as string));
          (user as any).changed('createdAt', true);
          await user.save({ transaction });
        }

        // Process roles
        if (roles && Array.isArray(roles)) {
          const stringRoles = roles.map((r: any) => (typeof r === 'string' ? r : (r?.name || r?.id || 'WARGA'))).filter(Boolean);
          const uniqueRoles = Array.from(new Set(stringRoles));

          await Role.destroy({ where: { userId: targetDocId }, transaction });
          for (let index = 0; index < uniqueRoles.length; index++) {
             const roleName = uniqueRoles[index];
             await Role.create({
               id: `ur_${targetDocId}_${roleName}_${Date.now()}_${index}`,
               name: roleName,
               userId: targetDocId,
               villageId: villageId || user.getDataValue('villageId')
             }, { transaction });
          }
        }
      }
    }

    await transaction.commit();

    logActivity({
      villageId: villageId || '',
      action: 'SAVE_FAMILY',
      targetId: resolvedFamilyId || familyId || '',
      targetName: `KK ${familyNoKK}`,
      description: `Penyimpanan data keluarga KK ${familyNoKK} (${Array.isArray(familyMembers) ? familyMembers.length : 0} anggota keluarga, ${deletedDocIds?.length || 0} dihapus)`,
      details: { familyId: resolvedFamilyId, noKK: familyNoKK, memberCount: familyMembers?.length, deletedDocIds },
      req,
    });

    res.json({ success: true, message: 'Family saved successfully' });
  } catch (error: any) {
    await transaction.rollback();

    let errorMessage = error.message;
    if (error.name === 'SequelizeValidationError' || error.name === 'SequelizeUniqueConstraintError') {
      if (error.errors && Array.isArray(error.errors)) {
        errorMessage = error.errors.map((e: any) => {
          if (e.path === 'email' || e.message?.includes('email')) {
            return `Email '${e.value || ''}' sudah digunakan oleh pengguna lain. Silakan kosongkan atau gunakan email lain.`;
          }
          return e.message;
        }).join(', ');
      }
    }

    const fs = require('fs');
    try {
      fs.writeFileSync('save_error.log', JSON.stringify({ message: errorMessage, stack: error.stack, type: error.name }, null, 2));
    } catch (e) {
      console.error('Failed to write save_error.log', e);
    }
    console.error('SAVE ERROR:', error);
    res.status(400).json({ success: false, message: errorMessage });
  }
};

export const getUserById = async (req: Request, res: Response): Promise<void> => {
  try {
    const { uid } = req.params;
    const user = await User.findByPk(uid as string, {
      include: [
        {
          model: Role,
          as: 'roles',
          attributes: ['id', 'name', 'villageId'],
        },
        {
          model: Village,
          attributes: ['id', 'name', 'config'],
          include: [
            {
              model: VillageSubscription,
              as: 'subscriptions',
              required: false
            }
          ]
        }
      ]
    });
    if (!user) {
      res.status(404).json({ success: false, message: 'User not found' });
      return;
    }

    // Auto-heal: Jika user memiliki villageId namun familyId atau uniqueCode masih kosong, otomatis lengkapi
    if (user.getDataValue('villageId')) {
      let needsUpdate = false;
      const updateData: any = {};

      if (!user.getDataValue('familyId') || user.getDataValue('familyId') === '') {
        const fallbackFamilyId = `FAM-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
        const fallbackStatus = user.getDataValue('statusHubungan') || 'KEPALA_KELUARGA';
        updateData.familyId = fallbackFamilyId;
        updateData.statusHubungan = fallbackStatus;
        user.setDataValue('familyId', fallbackFamilyId);
        user.setDataValue('statusHubungan', fallbackStatus);
        needsUpdate = true;
      }

      if (!user.getDataValue('uniqueCode') || user.getDataValue('uniqueCode') === '') {
        const generatedCode = await generateResidentUniqueCode();
        updateData.uniqueCode = generatedCode;
        user.setDataValue('uniqueCode', generatedCode);
        needsUpdate = true;
      }

      if (!user.getDataValue('alamat') || user.getDataValue('alamat') === '') {
        const v = await Village.findByPk(user.getDataValue('villageId'));
        if (v && v.getDataValue('address')) {
          updateData.alamat = v.getDataValue('address');
          user.setDataValue('alamat', v.getDataValue('address'));
          needsUpdate = true;
        }
      }

      if (needsUpdate) {
        await user.update(updateData);
      }

      // Pastikan juga role WARGA ada untuk keperluan iuran/tagihan
      const hasWarga = (user as any).roles?.some((r: any) => r.name === 'WARGA');
      if (!hasWarga) {
        try {
          await Role.create({
            id: `role_${uid}_WARGA_${Date.now()}`,
            name: 'WARGA',
            userId: uid as string,
            villageId: user.getDataValue('villageId')
          });
          if ((user as any).roles) {
            (user as any).roles.push({ id: `role_${uid}_WARGA_${Date.now()}`, name: 'WARGA', villageId: user.getDataValue('villageId') });
          }
        } catch (_) {}
      }
    }

    const userJSON = user.toJSON() as any;
    if (userJSON.roles) {
      userJSON.roles = userJSON.roles.map((r: any) => r.name).filter((val: any, idx: number, arr: any[]) => arr.indexOf(val) === idx);
    }
    if (!userJSON.familyId && userJSON.villageId) {
      userJSON.familyId = userJSON.uid;
    }
    res.json({ success: true, data: userJSON });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const cleanupIncompleteUsers = async (req: Request, res: Response): Promise<void> => {
  try {
    const orphanUsers = await User.findAll({
      where: {
        status: 'INCOMPLETE',
        [Op.or]: [
          { villageId: null },
          { villageId: '' },
          { villageId: '-' },
        ]
      },
      attributes: ['uid']
    });

    const uids = orphanUsers.map(u => u.getDataValue('uid'));

    if (uids.length === 0) {
      res.json({ success: true, message: 'Tidak ada akun incomplete yang perlu dibersihkan', count: 0 });
      return;
    }

    await Role.destroy({ where: { userId: uids } });
    const deletedCount = await User.destroy({ where: { uid: uids } });

    logActivity({
      villageId: null,
      action: 'CLEANUP_USERS',
      description: `Membersihkan ${deletedCount} akun berstatus INCOMPLETE tanpa desa`,
      details: { deletedUids: uids, count: deletedCount },
      req,
    });

    res.json({
      success: true,
      message: `Berhasil membersihkan ${deletedCount} akun incomplete`,
      count: deletedCount,
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const deleteUser = async (req: Request, res: Response): Promise<void> => {
  try {
    const { uid } = req.params;
    const user = await User.findByPk(uid as string);
    if (!user) {
      res.status(404).json({ success: false, message: 'User tidak ditemukan' });
      return;
    }

    const email = user.getDataValue('email');
    if (email === (process.env.SUPERADMIN_EMAIL || 'appsbeem@gmail.com')) {
      res.status(403).json({ success: false, message: 'Tidak dapat menghapus akun Super Admin' });
      return;
    }

    const userName = user.getDataValue('name') || user.getDataValue('email');
    const userVillageId = user.getDataValue('villageId');

    await Role.destroy({ where: { userId: uid } });
    await User.destroy({ where: { uid } });

    logActivity({
      villageId: userVillageId,
      action: 'DELETE_USER',
      targetId: uid as string,
      targetName: userName,
      description: `Penghapusan data pengguna "${userName}" (UID: ${uid})`,
      details: { uid, name: userName, email },
      req,
    });

    res.json({ success: true, message: 'User berhasil dihapus' });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const updateUserStatus = async (req: Request, res: Response): Promise<void> => {
  try {
    const { uid } = req.params;
    const { status, villageId } = req.body;
    
    const users = await User.findAll({
      where: {
        [Op.or]: [
          { uid: uid },
          { familyId: uid }
        ]
      }
    });

    if (!users || users.length === 0) {
      res.status(404).json({ success: false, message: 'User not found' });
      return;
    }
    
    const updateData: any = { status };
    if (villageId) updateData.villageId = villageId;

    // Jika status diubah menjadi ACTIVE (misal disetujui sebagai KK Baru)
    if (status === 'ACTIVE') {
      for (const u of users) {
        if (!u.getDataValue('uniqueCode') || u.getDataValue('uniqueCode') === '') {
          const generatedCode = await generateResidentUniqueCode();
          updateData.uniqueCode = generatedCode;
          u.setDataValue('uniqueCode', generatedCode);
        }
        if (!u.getDataValue('familyId') || u.getDataValue('familyId') === '') {
          const generatedFamId = `FAM-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
          updateData.familyId = generatedFamId;
          updateData.statusHubungan = u.getDataValue('statusHubungan') || 'Kepala Keluarga';
          u.setDataValue('familyId', generatedFamId);
          u.setDataValue('statusHubungan', updateData.statusHubungan);
        }
      }
    }

    const primaryFamilyId = users[0].getDataValue('familyId');
    await User.update(updateData, {
      where: {
        [Op.or]: [
          { uid: uid },
          { familyId: uid },
          ...(primaryFamilyId ? [{ familyId: primaryFamilyId }] : [])
        ]
      }
    });

    logActivity({
      villageId: villageId || users[0]?.getDataValue('villageId'),
      action: 'UPDATE_STATUS',
      targetId: uid as string,
      targetName: users[0]?.getDataValue('name') || uid as string,
      description: `Status pengguna "${users[0]?.getDataValue('name') || uid}" diubah menjadi "${status}"`,
      details: { uid, status, villageId, updatedUserCount: users.length },
      req,
    });

    const targetVillageId = villageId || users[0].getDataValue('villageId') || 'all';

    try {
      const firebaseService = require('../services/firebaseService');
      firebaseService.sendSyncNotification(targetVillageId, 'REFRESH_USERS');
    } catch (e) {
      console.error('Failed to send sync notification:', e);
    }

    res.json({ success: true, message: 'User status updated successfully', data: updateData });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};
export const updateUserRoles = async (req: Request, res: Response): Promise<void> => {
  const transaction = await sequelize.transaction();
  try {
    const { uid } = req.params;
    const { roles, villageId } = req.body;
    
    if (!roles || !Array.isArray(roles)) {
      res.status(400).json({ success: false, message: 'Roles harus berupa array string' });
      await transaction.rollback();
      return;
    }

    const user = await User.findByPk(uid as string, { transaction });
    if (!user) {
      res.status(404).json({ success: false, message: 'User not found' });
      await transaction.rollback();
      return;
    }

    // Proteksi eskalasi hak akses (Privilege Escalation Guard)
    const fbUser = (req as AuthRequest).firebaseUser;
    const callerIsSuperAdmin = fbUser ? await isSuperAdminUser(fbUser.uid, fbUser.email) : false;
    const normalizedRequestedRoles = roles.map((r: any) => String(r || '').trim().toUpperCase());

    if (!callerIsSuperAdmin) {
      if (normalizedRequestedRoles.includes('SUPER_ADMIN')) {
        res.status(403).json({ success: false, message: 'Hanya Super Admin yang dapat memberikan hak akses SUPER_ADMIN' });
        await transaction.rollback();
        return;
      }

      const targetIsSuperAdmin = await isSuperAdminUser(uid as string, user.getDataValue('email'));
      if (targetIsSuperAdmin) {
        res.status(403).json({ success: false, message: 'Tidak diizinkan mengubah hak akses akun Super Admin' });
        await transaction.rollback();
        return;
      }

      if (fbUser) {
        const callerUser = await User.findByPk(fbUser.uid, { transaction });
        const callerVillageId = callerUser?.getDataValue('villageId');
        const targetVillageId = user.getDataValue('villageId');
        if (!callerVillageId || (targetVillageId && callerVillageId !== targetVillageId)) {
          res.status(403).json({ success: false, message: 'Tidak diizinkan mengubah jabatan warga dari desa lain' });
          await transaction.rollback();
          return;
        }
      }
    }

    // Hapus role lama untuk user ini
    await Role.destroy({ where: { userId: uid }, transaction });

    // Insert role baru
    const uniqueRoles = roles.filter((val: any, idx: number, arr: any[]) => arr.indexOf(val) === idx) as string[];
    for (let index = 0; index < uniqueRoles.length; index++) {
      const roleName = uniqueRoles[index];
      await Role.create({
        id: `ur_${uid}_${roleName}_${Date.now()}_${index}`,
        name: roleName,
        userId: uid,
        villageId: villageId || user.getDataValue('villageId')
      }, { transaction });
    }

    await transaction.commit();
    
    try {
      const firebaseService = require('../services/firebaseService');
      firebaseService.sendSyncNotification(villageId || user.getDataValue('villageId') || 'all', 'REFRESH_USERS');
    } catch (e) {
      console.error('Failed to send sync notification:', e);
    }
    
    res.json({ success: true, message: 'Roles updated successfully' });
  } catch (error: any) {
    await transaction.rollback();
    res.status(500).json({ success: false, message: error.message });
  }
};

export const linkUserAccount = async (req: Request, res: Response): Promise<void> => {
  const transaction = await sequelize.transaction();
  try {
    const { pendingUid, targetUid, villageId } = req.body;
    if (!pendingUid || !targetUid) {
      res.status(400).json({ success: false, message: 'pendingUid dan targetUid wajib diisi' });
      await transaction.rollback();
      return;
    }

    if (pendingUid === targetUid) {
      res.json({ success: true, message: 'Data sudah terkait' });
      await transaction.rollback();
      return;
    }

    const pendingUser = await User.findByPk(pendingUid, { transaction });
    const targetUser = await User.findByPk(targetUid, { transaction });

    if (!pendingUser || !targetUser) {
      res.status(404).json({ success: false, message: 'User tidak ditemukan di database' });
      await transaction.rollback();
      return;
    }

    const email = pendingUser.getDataValue('email');
    const photoUrl = pendingUser.getDataValue('photoUrl');
    const name = targetUser.getDataValue('name') || pendingUser.getDataValue('name');
    const nik = targetUser.getDataValue('nik');
    const noKK = targetUser.getDataValue('noKK');
    const familyId = targetUser.getDataValue('familyId') === targetUid ? pendingUid : targetUser.getDataValue('familyId');
    const alamat = targetUser.getDataValue('alamat');
    const tempatLahir = targetUser.getDataValue('tempatLahir');
    const tanggalLahir = targetUser.getDataValue('tanggalLahir');
    const jenisKelamin = targetUser.getDataValue('jenisKelamin');
    const agama = targetUser.getDataValue('agama');
    const pekerjaan = targetUser.getDataValue('pekerjaan');
    const statusHubungan = targetUser.getDataValue('statusHubungan');
    const statusPerkawinan = targetUser.getDataValue('statusPerkawinan');
    const uniqueCode = targetUser.getDataValue('uniqueCode');
    const phoneNumber = targetUser.getDataValue('phoneNumber') || pendingUser.getDataValue('phoneNumber');
    const villageIdVal = villageId || targetUser.getDataValue('villageId') || pendingUser.getDataValue('villageId');

    // Update Role
    await Role.update({ userId: pendingUid }, { where: { userId: targetUid }, transaction });

    // Update ChatMessage
    try {
      await ChatMessage.update({ senderUid: pendingUid }, { where: { senderUid: targetUid }, transaction });
      await ChatMessage.update({ receiverUid: pendingUid }, { where: { receiverUid: targetUid }, transaction });
    } catch {
      // Abaikan jika error
    }

    // Update User familyId references
    await User.update({ familyId: pendingUid }, { where: { familyId: targetUid }, transaction });

    // Update DuesJournal and JimpitanHistory references
    try {
      await DuesJournal.update({ kkId: pendingUid }, { where: { kkId: targetUid }, transaction });
      await JimpitanHistory.update({ kkId: pendingUid }, { where: { kkId: targetUid }, transaction });
    } catch {
      // Abaikan jika error
    }

    // Pertahankan createdAt dari targetUser (warga lama) agar tanggal efektif tidak berubah
    const targetCreatedAt = targetUser.getDataValue('createdAt');

    // Destroy targetUser (the offline dummy record)
    await User.destroy({ where: { uid: targetUid }, transaction });

    // Update pendingUser with all details and set status ACTIVE
    await pendingUser.update({
      name,
      email,
      photoUrl,
      nik,
      noKK,
      familyId,
      alamat,
      tempatLahir,
      tanggalLahir,
      jenisKelamin,
      agama,
      pekerjaan,
      statusHubungan,
      statusPerkawinan,
      uniqueCode,
      phoneNumber,
      villageId: villageIdVal,
      status: 'ACTIVE'
    }, { transaction });

    if (targetCreatedAt) {
      (pendingUser as any).setDataValue('createdAt', targetCreatedAt);
      (pendingUser as any).changed('createdAt', true);
      await pendingUser.save({ transaction });
    }

    await transaction.commit();

    logActivity({
      villageId: villageIdVal,
      action: 'LINK_ACCOUNT',
      targetId: pendingUid,
      targetName: name,
      description: `Menautkan akun pendaftar "${pendingUser.getDataValue('name') || email}" ke data warga lama "${targetUser.getDataValue('name')}" (NIK: ${nik || '-'}). Record offline lama digantikan dengan akun pendaftar.`,
      details: { pendingUid, targetUid, email, nik, noKK, name },
      req,
    });

    try {
      const firebaseService = require('../services/firebaseService');
      firebaseService.sendSyncNotification(villageIdVal || 'all', 'REFRESH_USERS');
    } catch (e) {
      console.error('Failed to send sync notification:', e);
    }

    res.json({ success: true, message: 'Data pendaftar berhasil dikaitkan ke warga lama' });
  } catch (error: any) {
    if (transaction) await transaction.rollback();
    res.status(500).json({ success: false, message: error.message });
  }
};


// Menus
const isVersionAtLeast = (ver: string, minVer: string): boolean => {
  const a = ver.split('.').map((n) => parseInt(n, 10) || 0);
  const b = minVer.split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    const va = a[i] || 0;
    const vb = b[i] || 0;
    if (va > vb) return true;
    if (va < vb) return false;
  }
  return true;
};

export const getMenus = async (req: Request, res: Response): Promise<void> => {
  try {
    const menus = await Menu.findAll({
      order: [['order', 'ASC']]
    });

    // Menu Fase 1 & 2 (Pengumuman RT, Kontak Darurat, Layanan Warga) hanya dikirim ke APK >= 1.11.0
    // atau Dashboard Admin (yang menyertakan header Authorization / ?includeAll=1),
    // agar APK versi lama (1.10.4 / 1.10.5) tidak menampilkan ikon menu yang belum didukung.
    const v111MenuIds = new Set(['announcements', 'emergency', 'citizen_services']);
    const includeAll = String(req.query.includeAll || '') === '1';
    const hasAuthHeader = Boolean(req.headers.authorization && req.headers.authorization.startsWith('Bearer '));
    const appVer = String(req.query.v || req.query.appVersion || '').trim();
    const supportsV111 = includeAll || hasAuthHeader || (appVer !== '' && isVersionAtLeast(appVer, '1.11.0'));

    const filtered = supportsV111
      ? menus
      : menus.filter((m: any) => !v111MenuIds.has(String(m.getDataValue('id') || '')));

    res.json({ success: true, data: filtered });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const updateMenu = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { isActive, description, villageId, label, icon, order, position, isCore } = req.body;
    
    const [menu, created] = await Menu.findOrCreate({
      where: { id },
      defaults: { isActive, description, villageId, label, icon, order, position, isCore }
    });
    
    if (!created) {
      await menu.update({ isActive, description, villageId, label, icon, order, position, isCore });
    }
    
    res.json({ success: true, data: menu });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const deleteMenu = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    await Menu.destroy({ where: { id } });
    res.json({ success: true, message: 'Menu deleted' });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Slides
export const getSlides = async (req: Request, res: Response): Promise<void> => {
  try {
    const { villageId } = req.query;
    const whereClause: any = {};
    if (villageId) {
      whereClause.villageId = villageId;
    }
    const slides = await Slide.findAll({ where: whereClause });
    res.json({ success: true, data: slides });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const createSlide = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id, title, subtitle, type, imageBase64, textColor, value, status, villageId } = req.body;
    const slide = await Slide.create({ id, title, subtitle, type, imageBase64, textColor, value, status, villageId });
    res.json({ success: true, data: slide });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const updateSlide = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { title, subtitle, type, imageBase64, textColor, value, status, villageId } = req.body;
    
    const slide = await Slide.findByPk(id as string);
    if (!slide) {
      res.status(404).json({ success: false, message: 'Slide not found' });
      return;
    }
    
    await slide.update({ title, subtitle, type, imageBase64, textColor, value, status, villageId });
    res.json({ success: true, data: slide });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const deleteSlide = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    await Slide.destroy({ where: { id } });
    res.json({ success: true, message: 'Slide deleted' });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// FCM Token
export const updateFcmToken = async (req: Request, res: Response): Promise<void> => {
  try {
    const { uid } = req.params;
    // Support both 'token' and 'fcmToken' field names from Flutter
    const fcmToken = req.body.token ?? req.body.fcmToken;
    if (!fcmToken) {
      res.status(400).json({ success: false, message: 'token is required' });
      return;
    }
    await User.update({ fcmToken } as any, { where: { uid } });
    res.json({ success: true });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const removeFcmToken = async (req: Request, res: Response): Promise<void> => {
  try {
    const { uid } = req.params;
    await User.update({ fcmToken: null } as any, { where: { uid } });
    res.json({ success: true });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Cooldown map untuk mencegah spam log saat warga membuka/tutup aplikasi dalam waktu singkat (cooldown 15 menit)
const appOpenCooldownMap = new Map<string, number>();
const APP_OPEN_COOLDOWN_MS = 15 * 60 * 1000; // 15 menit

export const updateOnlineStatus = async (req: Request, res: Response): Promise<void> => {
  try {
    const uid = String(req.params.uid);
    const { isOnline } = req.body;
    const now = new Date();
    const updateData: any = { 
      isOnline: !!isOnline,
      lastSeen: now 
    };
    await User.update(updateData, { where: { uid } });

    // Catat log jika status online = true (warga membuka aplikasi) dan sudah lewat masa cooldown 15 menit
    if (isOnline) {
      const lastLoggedTime = appOpenCooldownMap.get(uid) || 0;
      const nowMs = Date.now();
      if (nowMs - lastLoggedTime > APP_OPEN_COOLDOWN_MS) {
        appOpenCooldownMap.set(uid, nowMs);

        // Bersihkan entri lama jika map terlalu besar
        if (appOpenCooldownMap.size > 5000) {
          for (const [k, timestamp] of appOpenCooldownMap.entries()) {
            if (nowMs - timestamp > APP_OPEN_COOLDOWN_MS) {
              appOpenCooldownMap.delete(k);
            }
          }
        }

        // Ambil info user secara non-blocking untuk detail log
        User.findByPk(uid).then((user) => {
          if (user) {
            const userName = user.getDataValue('name') || user.getDataValue('email') || uid;
            const userVillageId = user.getDataValue('villageId');
            logActivity({
              villageId: userVillageId,
              userId: uid,
              userName,
              userEmail: user.getDataValue('email'),
              action: 'APP_OPEN',
              targetId: uid,
              targetName: userName,
              description: `Warga "${userName}" membuka aplikasi Jimpitan`,
              details: {
                uid,
                name: userName,
                villageId: userVillageId,
                lastSeen: now.toISOString(),
              },
              req,
            });
          }
        }).catch((err) => {
          console.error('Error logging APP_OPEN:', err);
        });
      }
    }

    res.json({ success: true });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};


export const bulkImportUsers = async (req: Request, res: Response): Promise<void> => {
  const transaction = await sequelize.transaction();
  try {
    const { villageId, users } = req.body;
    
    if (!users || !Array.isArray(users)) {
      res.status(400).json({ success: false, message: 'Invalid users data' });
      return;
    }

    // Group by noKK (Nomor Kartu Keluarga)
    const families: Record<string, any[]> = {};
    for (const u of users) {
      const code = u.noKK || 'NO_KK';
      if (!families[code]) families[code] = [];
      families[code].push(u);
    }

    for (const [code, members] of Object.entries(families)) {
      // Find if familyId exists for this noKK
      let familyId = `FAM-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
      
      const existingUser = await User.findOne({ where: { noKK: code, villageId }, transaction });
      if (existingUser && existingUser.getDataValue('familyId')) {
        familyId = existingUser.getDataValue('familyId');
      }

      for (const member of members) {
        let docId = member.nik ? `UID-${member.nik}` : `UID-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
        const { roles, email, ...userData } = member;
        
        let rawEmail = email ? email.trim() : '';
        if (rawEmail === '-' || rawEmail.toLowerCase() === 'kosong' || rawEmail === '.') {
            rawEmail = '';
        }

        // Atasi error Duplicate Entry jika email kosong (karena email bersifat unique di DB)
        const sanitizedEmail = (typeof rawEmail === 'string' && rawEmail.trim().length > 0 && rawEmail.includes('@'))
          ? rawEmail.trim()
          : null;

        const memberName = (member.name || member.namaLengkap || member.nama || 'Warga').toString().trim();
        const statusKawin = member.statusPerkawinan || member.status_perkawinan || 'Belum Kawin';

        const sanitizedMemberData = {
          ...userData,
          name: memberName,
          email: sanitizedEmail,
          statusPerkawinan: statusKawin,
          statusHidup: (member.statusHidup === 'Hidup' ? 'Aktif' : (member.statusHidup || 'Aktif')),
        };

        const [user, created] = await User.findOrCreate({
          where: { uid: docId },
          defaults: {
            uid: docId,
            familyId,
            villageId,
            status: 'ACTIVE',
            ...sanitizedMemberData
          },
          transaction
        });

        if (!created) {
          await user.update({
            familyId,
            villageId,
            status: 'ACTIVE',
            ...sanitizedMemberData
          }, { transaction });
        }

        if (userData.createdAt) {
          (user as any).setDataValue('createdAt', new Date(userData.createdAt as string));
          (user as any).changed('createdAt', true);
          await user.save({ transaction });
        }

        // Process roles
        const rawRoles = (roles && Array.isArray(roles) && roles.length > 0) ? roles : ['WARGA'];
        const stringRoles = rawRoles.map((r: any) => (typeof r === 'string' ? r : (r?.name || r?.id || 'WARGA'))).filter(Boolean);
        const uniqueRoles = Array.from(new Set(stringRoles));

        await Role.destroy({ where: { userId: docId }, transaction });
        for (let index = 0; index < uniqueRoles.length; index++) {
           const roleName = uniqueRoles[index];
           await Role.create({
             id: `ur_${docId}_${roleName}_${Date.now()}_${index}`,
             userId: docId,
             name: roleName,
             villageId
           }, { transaction });
        }
      }
    }

    await transaction.commit();

    logActivity({
      villageId: villageId || '',
      action: 'IMPORT_USERS',
      description: `Import data warga sebanyak ${Array.isArray(users) ? users.length : 0} orang ke desa ${villageId || ''}`,
      details: { count: Array.isArray(users) ? users.length : 0, villageId },
      req,
    });

    res.json({ success: true, message: 'Users imported successfully' });
  } catch (error: any) {
    await transaction.rollback();
    
    let errorMessage = error.message;
    if (error.name === 'SequelizeValidationError' || error.name === 'SequelizeUniqueConstraintError') {
      errorMessage = error.errors.map((e: any) => {
        if (e.path === 'email' && e.type === 'unique violation') {
          return `Email '${e.value}' sudah digunakan oleh orang lain. Email tidak boleh kembar/sama, silakan kosongkan (hapus isi kolom email) jika tidak punya.`;
        }
        return e.message;
      }).join(', ');
    }
    
    res.status(500).json({ success: false, message: errorMessage });
  }
};

/**
 * Mengambil Riwayat Log Aktivitas Pengguna (Audit Trail)
 * GET /api/master/activity-logs
 */
export const getActivityLogs = async (req: Request, res: Response): Promise<void> => {
  try {
    const { villageId, action, search, limit = '50', page = '1' } = req.query;
    const limitNum = Math.min(Math.max(parseInt(limit as string, 10) || 50, 1), 200);
    const pageNum = Math.max(parseInt(page as string, 10) || 1, 1);
    const offset = (pageNum - 1) * limitNum;

    const whereClause: any = {};
    if (villageId && villageId !== 'ALL') {
      whereClause.villageId = villageId;
    }
    if (action && action !== 'ALL') {
      whereClause.action = action;
    }
    if (search) {
      const q = `%${search}%`;
      whereClause[Op.or] = [
        { userName: { [Op.like]: q } },
        { userEmail: { [Op.like]: q } },
        { targetName: { [Op.like]: q } },
        { description: { [Op.like]: q } },
        { action: { [Op.like]: q } },
      ];
    }

    const { count, rows } = await ActivityLog.findAndCountAll({
      where: whereClause,
      order: [['createdAt', 'DESC']],
      limit: limitNum,
      offset,
      include: [
        { model: Village, attributes: ['id', 'name', 'uniqueCode'], required: false }
      ]
    });

    res.json({
      success: true,
      data: rows,
      total: count,
      page: pageNum,
      limit: limitNum,
      totalPages: Math.ceil(count / limitNum),
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};



