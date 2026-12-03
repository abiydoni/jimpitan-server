import { Request, Response } from 'express';
import { AuthRequest } from '../middlewares/authMiddleware';
import {
  Village, SubscriptionPlan, VillageSubscription, Invoice, User, SystemSetting,
  Role, Menu, Slide, Schedule, Tariff, Exemption, InventoryItem, InventoryLoan,
  DuesJournal, JimpitanHistory, ChatMessage, GroupReadState, WaBlastHistory,
  ActivityLog, Announcement, EmergencyContact, CitizenReport, LetterRequest, ScheduleSwap, sequelize
} from '../models';
import { Op } from 'sequelize';
import { addJakartaDays, addJakartaMonths } from '../utils/jakartaTime';
import { logActivity } from '../utils/activityLogger';
import {
  notifySaasPaymentSubmitted,
  notifySaasPaymentVerified,
  notifySaasInvoiceReminder
} from '../utils/notificationHelper';

// ==========================================
// 1. Subscription Plan CRUD
// ==========================================
export const getPlans = async (req: Request, res: Response): Promise<void> => {
  try {
    const plans = await SubscriptionPlan.findAll();
    // Urutkan dari masa paket terendah (ascending)
    plans.sort((a, b) => {
      const getMonths = (p: any) => {
        const m = Number(p.getDataValue('durationMonths')) || 1;
        const u = String(p.getDataValue('durationUnit')).toUpperCase();
        if (u.includes('YEAR') || u.includes('TAHUN')) return m * 12;
        if (u.includes('WEEK') || u.includes('MINGGU')) return m * 0.25;
        return m;
      };
      return getMonths(a) - getMonths(b);
    });
    let taxPercentage = 10;
    try {
      const taxSetting = await SystemSetting.findOne({ where: { key: 'TAX_PERCENTAGE' } });
      if (taxSetting) taxPercentage = parseFloat(taxSetting.getDataValue('value') || '10');
    } catch (err) {
      console.error('Failed to fetch TAX_PERCENTAGE setting:', err);
    }
    res.json({ success: true, data: plans, taxPercentage });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const createPlan = async (req: Request, res: Response): Promise<void> => {
  try {
    const { name, basePrice, pricePerKk, maxKk, features, durationMonths, durationUnit } = req.body;
    const plan = await SubscriptionPlan.create({ name, basePrice, pricePerKk: pricePerKk || 0, maxKk, features, durationMonths: durationMonths || 1, durationUnit: durationUnit || 'MONTHLY' });
    res.status(201).json({ success: true, data: plan });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const updatePlan = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const plan = await SubscriptionPlan.findByPk(id as string);
    if (!plan) { res.status(404).json({ success: false, message: 'Plan not found' }); return; }
    
    await plan.update(req.body);
    res.json({ success: true, data: plan });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const deletePlan = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const plan = await SubscriptionPlan.findByPk(id as string);
    if (!plan) { res.status(404).json({ success: false, message: 'Plan not found' }); return; }
    
    await plan.destroy();
    res.json({ success: true, message: 'Plan deleted successfully' });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ==========================================
// 2. Village Subscription Management
// ==========================================
export const getVillageSubscriptions = async (req: Request, res: Response): Promise<void> => {
  try {
    const subs = await VillageSubscription.findAll({
      include: [
        { model: Village, as: 'village', attributes: ['name', 'uniqueCode'] },
        { model: SubscriptionPlan, as: 'plan', attributes: ['name', 'basePrice', 'pricePerKk'] }
      ]
    });
    res.json({ success: true, data: subs });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getVillageSubscription = async (req: Request, res: Response): Promise<void> => {
  try {
    const { villageId } = req.params;
    const sub = await VillageSubscription.findOne({
      where: { villageId: villageId as string },
      include: [
        { model: Village, as: 'village', attributes: ['name', 'uniqueCode'] },
        { model: SubscriptionPlan, as: 'plan', attributes: ['name', 'basePrice', 'pricePerKk'] }
      ]
    });
    if (!sub) {
      res.status(404).json({ success: false, message: 'Subscription not found' });
      return;
    }
    res.json({ success: true, data: sub });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};


export const assignSubscription = async (req: Request, res: Response): Promise<void> => {
  try {
    const { villageId, planId, months } = req.body;
    
    let sub = await VillageSubscription.findOne({ where: { villageId } });
    if (sub) {
      const currentEndDate = sub.getDataValue('endDate');
      const isStillActive = currentEndDate && new Date(currentEndDate) > new Date();
      
      const startDate = isStillActive ? sub.getDataValue('startDate') : new Date();
      const baseDate = isStillActive ? new Date(currentEndDate) : new Date();
      const newEndDate = addJakartaMonths(baseDate, months || 1);

      await sub.update({ planId, status: 'ACTIVE', startDate, endDate: newEndDate });
    } else {
      const startDate = new Date();
      const endDate = addJakartaMonths(startDate, months || 1);
      sub = await VillageSubscription.create({ villageId, planId, status: 'ACTIVE', startDate, endDate });
    }
    
    res.json({ success: true, data: sub });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const updateSubscription = async (req: Request, res: Response): Promise<void> => {
  try {
    const { villageId } = req.params;
    const { planId, status, endDate } = req.body;
    
    let sub = await VillageSubscription.findOne({ where: { villageId } });
    if (!sub) { 
        sub = await VillageSubscription.create({ villageId, planId, status, startDate: new Date(), endDate });
    } else {
        await sub.update({ planId, status, endDate });
    }
    res.json({ success: true, data: sub });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ==========================================
// 3. Invoices Management
// ==========================================
export const getAllInvoices = async (req: Request, res: Response): Promise<void> => {
  try {
    const invoices = await Invoice.findAll({
      include: [{ model: Village, as: 'village', attributes: ['name'] }],
      order: [['createdAt', 'DESC']]
    });
    res.json({ success: true, data: invoices });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const approvePayment = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const invoice = await Invoice.findByPk(id as string);
    if (!invoice) { res.status(404).json({ success: false, message: 'Invoice not found' }); return; }

    if (invoice.getDataValue('status') === 'PAID') {
      res.status(400).json({ success: false, message: 'Invoice sudah berstatus LUNAS.' });
      return;
    }

    const villageId = invoice.getDataValue('villageId');

    // Cari paket yang sesuai dengan invoice agar planId di village_subscriptions ikut terupdate (bukan tetap Free/Trial)
    let matchedPlan: any = null;
    const invPlanId = invoice.getDataValue('planId');
    if (invPlanId) {
      matchedPlan = await SubscriptionPlan.findByPk(invPlanId);
    }

    if (!matchedPlan) {
      const allPlans = await SubscriptionPlan.findAll();
      const invPlanName = String(invoice.getDataValue('planName') || '').trim().toLowerCase();
      const invBaseAmount = parseFloat(String(invoice.getDataValue('baseAmount') || '0')) || 0;
      const invDuration = parseInt(String(invoice.getDataValue('durationMonths') || '0'), 10) || 0;

      // 1. Cocokkan berdasarkan nama paket persis (case-insensitive)
      if (invPlanName) {
        matchedPlan = allPlans.find((p: any) =>
          String(p.getDataValue('name') || '').trim().toLowerCase() === invPlanName
        ) || null;
      }

      // 2. Fallback: cocokkan berdasarkan sebagian nama paket (misal 'Flat (Bulanan)' / 'Paket 1 Bulan')
      if (!matchedPlan && invPlanName) {
        matchedPlan = allPlans.find((p: any) => {
          const pName = String(p.getDataValue('name') || '').trim().toLowerCase();
          return pName.includes(invPlanName) || invPlanName.includes(pName);
        }) || null;
      }

      // 3. Fallback: cocokkan berdasarkan basePrice + durationMonths (kecualikan paket gratis/trial)
      if (!matchedPlan && invBaseAmount > 0) {
        matchedPlan = allPlans.find((p: any) => {
          const pBase = parseFloat(String(p.getDataValue('basePrice') || '0')) || 0;
          const pDur = parseInt(String(p.getDataValue('durationMonths') || '1'), 10) || 1;
          const pName = String(p.getDataValue('name') || '').toLowerCase();
          const isFree = pName.includes('trial') || pName.includes('free') || (pBase === 0 && Number(p.getDataValue('pricePerKk') || 0) === 0);
          return !isFree && Math.abs(pBase - invBaseAmount) < 1 && (invDuration === 0 || pDur === invDuration);
        }) || null;
      }

      // 4. Fallback terakhir: cocokkan basePrice saja (bukan gratis/trial)
      if (!matchedPlan && invBaseAmount > 0) {
        matchedPlan = allPlans.find((p: any) => {
          const pBase = parseFloat(String(p.getDataValue('basePrice') || '0')) || 0;
          const pName = String(p.getDataValue('name') || '').toLowerCase();
          const isFree = pName.includes('trial') || pName.includes('free') || (pBase === 0 && Number(p.getDataValue('pricePerKk') || 0) === 0);
          return !isFree && Math.abs(pBase - invBaseAmount) < 1;
        }) || null;
      }
    }

    const resolvedPlanId = matchedPlan ? matchedPlan.getDataValue('id') : (invPlanId || null);

    // Update status invoice menjadi PAID (dan simpan planId jika sebelumnya kosong)
    const invoiceUpdate: any = { status: 'PAID' };
    if (resolvedPlanId && !invPlanId) {
      invoiceUpdate.planId = resolvedPlanId;
    }
    try {
      await invoice.update(invoiceUpdate);
    } catch (_) {
      await invoice.update({ status: 'PAID' });
    }

    // Hitung durasi perpanjangan secara akurat sesuai durationUnit
    const rawDuration = parseInt(String(invoice.getDataValue('durationMonths') || matchedPlan?.getDataValue('durationMonths') || 1), 10) || 1;
    const rawUnit = String(invoice.getDataValue('durationUnit') || matchedPlan?.getDataValue('durationUnit') || 'MONTHLY').toUpperCase();

    const now = new Date();
    const extendDate = (base: Date): Date => {
      if (rawUnit.includes('WEEK') || rawUnit.includes('MINGGU')) {
        return addJakartaDays(base, rawDuration * 7);
      }
      if ((rawUnit.includes('YEAR') || rawUnit.includes('TAHUN')) && rawDuration < 12) {
        return addJakartaMonths(base, rawDuration * 12);
      }
      return addJakartaMonths(base, rawDuration);
    };

    // Perpanjang & update planId langganan desa di village_subscriptions
    let newEndDate: Date | null = null;
    const sub = await VillageSubscription.findOne({ where: { villageId } });
    if (sub) {
      const currentEndRaw = sub.getDataValue('endDate');
      const currentEnd = currentEndRaw ? new Date(currentEndRaw) : now;
      const baseDate = currentEnd > now ? currentEnd : now;
      newEndDate = extendDate(baseDate);

      const subUpdate: any = { status: 'ACTIVE', endDate: newEndDate };
      if (resolvedPlanId) {
        subUpdate.planId = resolvedPlanId;
      }
      await sub.update(subUpdate);
    } else if (resolvedPlanId) {
      newEndDate = extendDate(now);
      await VillageSubscription.create({
        villageId,
        planId: resolvedPlanId,
        status: 'ACTIVE',
        startDate: now,
        endDate: newEndDate,
        autoRenew: true,
      });
    }

    const village = await Village.findByPk(villageId);
    const villageName = village?.getDataValue('name') || villageId;

    await notifySaasPaymentVerified({
      invoiceId: invoice.getDataValue('id'),
      villageId,
      villageName,
      planName: invoice.getDataValue('planName') || matchedPlan?.getDataValue('name'),
      durationMonths: rawDuration,
      totalAmount: Number(invoice.getDataValue('totalAmount')) || 0,
      newEndDate
    }, 'APPROVED');

    res.json({
      success: true,
      message: 'Payment approved, subscription plan updated & extended, notification sent.',
      data: { villageId, planId: resolvedPlanId, newEndDate }
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const rejectPayment = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const invoice = await Invoice.findByPk(id as string);
    if (!invoice) { res.status(404).json({ success: false, message: 'Invoice not found' }); return; }

    const villageId = invoice.getDataValue('villageId');

    // Kembalikan status ke UNPAID agar bisa upload ulang bukti, dan kosongkan paymentProof
    await invoice.update({ status: 'UNPAID', paymentProof: null });

    const village = await Village.findByPk(villageId);
    const villageName = village?.getDataValue('name') || villageId;

    await notifySaasPaymentVerified({
      invoiceId: invoice.getDataValue('id'),
      villageId,
      villageName,
      planName: invoice.getDataValue('planName'),
      durationMonths: invoice.getDataValue('durationMonths'),
      totalAmount: Number(invoice.getDataValue('totalAmount')) || 0
    }, 'REJECTED');

    res.json({ success: true, message: 'Payment rejected, status changed back to UNPAID, notification sent.' });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const resendInvoiceNotification = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const invoice = await Invoice.findByPk(id as string);
    if (!invoice) {
      res.status(404).json({ success: false, message: 'Tagihan tidak ditemukan.' });
      return;
    }

    const villageId = invoice.getDataValue('villageId');
    const status = String(invoice.getDataValue('status') || 'UNPAID');
    const village = await Village.findByPk(villageId);
    const villageName = village?.getDataValue('name') || villageId;
    const sub = await VillageSubscription.findOne({ where: { villageId } });
    const currentEndDate = sub ? sub.getDataValue('endDate') : null;

    const payload = {
      invoiceId: invoice.getDataValue('id'),
      villageId,
      villageName,
      planName: invoice.getDataValue('planName'),
      durationMonths: invoice.getDataValue('durationMonths'),
      totalAmount: Number(invoice.getDataValue('totalAmount')) || 0,
      status,
      dueDate: invoice.getDataValue('dueDate'),
      newEndDate: currentEndDate,
      isResend: true
    };

    let notifResult;
    let statusLabel = '';

    if (status === 'PAID') {
      notifResult = await notifySaasPaymentVerified(payload, 'APPROVED');
      statusLabel = 'LUNAS (Disetujui)';
    } else if (status === 'PENDING_VERIFICATION') {
      notifResult = await notifySaasPaymentSubmitted(payload);
      statusLabel = 'Menunggu Verifikasi';
    } else {
      notifResult = await notifySaasInvoiceReminder(payload);
      statusLabel = status === 'EXPIRED' ? 'Kedaluwarsa' : 'Pengingat Belum Bayar';
    }

    res.json({
      success: true,
      message: `Notifikasi (${statusLabel}) berhasil dikirim ulang ke Admin Pusat & ${notifResult.userNotifiedCount} pengurus desa.`,
      data: {
        invoiceId: invoice.getDataValue('id'),
        status,
        ...notifResult
      }
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const deleteInvoice = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const invoice = await Invoice.findByPk(id as string);
    if (!invoice) { res.status(404).json({ success: false, message: 'Invoice not found' }); return; }

    await invoice.destroy();
    res.json({ success: true, message: 'Invoice deleted successfully.' });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ==========================================
// 4. API Untuk Pengguna (Warga / RT)
// ==========================================
export const getVillageInvoice = async (req: Request, res: Response): Promise<void> => {
  try {
    const { villageId } = req.params;
    const invoices = await Invoice.findAll({
      where: { villageId },
      order: [['createdAt', 'DESC']]
    });

    // Auto-expire invoice UNPAID yang sudah melewati dueDate agar tampilan APK otomatis kembali normal
    const now = new Date();
    for (const inv of invoices) {
      const st = String(inv.getDataValue('status') || '');
      const dueRaw = inv.getDataValue('dueDate');
      if (st === 'UNPAID' && dueRaw && new Date(dueRaw) < now) {
        try {
          await inv.update({ status: 'EXPIRED' });
          inv.setDataValue('status', 'EXPIRED');
        } catch (e) {
          console.error('Failed auto-expiring overdue UNPAID invoice:', e);
        }
      }
    }

    res.json({ success: true, data: invoices });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const cancelInvoice = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { villageId } = req.body || {};

    const invoice = await Invoice.findByPk(id as string);
    if (!invoice) {
      res.status(404).json({ success: false, message: 'Tagihan tidak ditemukan.' });
      return;
    }

    if (villageId && String(invoice.getDataValue('villageId')) !== String(villageId)) {
      res.status(403).json({ success: false, message: 'Akses ditolak: tagihan bukan milik desa ini.' });
      return;
    }

    const currentStatus = String(invoice.getDataValue('status') || '');
    if (currentStatus !== 'UNPAID') {
      res.status(400).json({
        success: false,
        message: currentStatus === 'PAID'
          ? 'Tagihan yang sudah lunas tidak dapat dibatalkan.'
          : (currentStatus === 'PENDING_VERIFICATION'
            ? 'Tagihan sedang diverifikasi admin dan tidak dapat dibatalkan.'
            : 'Tagihan sudah kedaluwarsa atau dibatalkan sebelumnya.')
      });
      return;
    }

    await invoice.update({ status: 'EXPIRED' });
    res.json({
      success: true,
      message: 'Pesanan tagihan berhasil dibatalkan.',
      data: invoice
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const orderPlan = async (req: Request, res: Response): Promise<void> => {
  try {
    const { villageId } = req.params;
    const { planId } = req.body;
    
    const plan = await SubscriptionPlan.findByPk(planId);
    if (!plan) { res.status(404).json({ success: false, message: 'Plan not found' }); return; }

    const isTrialPlan = plan.getDataValue('name')?.toLowerCase().includes('trial') || (Number(plan.getDataValue('basePrice')) === 0 && Number(plan.getDataValue('pricePerKk')) === 0);
    if (isTrialPlan) {
      const existingSub = await VillageSubscription.findOne({ where: { villageId: villageId as string } });
      if (existingSub) {
        res.status(400).json({
          success: false,
          message: 'Paket Uji Coba Gratis (Trial 1 Bulan) hanya berlaku satu kali saat pendaftaran awal. Silakan pilih salah satu paket berbayar untuk melanjutkan layanan.'
        });
        return;
      }
    }

    const village = await Village.findByPk(villageId as string);
    if (!village) { res.status(404).json({ success: false, message: 'Village not found' }); return; }

    // Count KK based on distinct familyId
    const kkCount = await User.count({
      where: { villageId, familyId: { [Op.ne]: null } },
      col: 'familyId',
      distinct: true
    }) || 0; 
    const baseAmount = plan.getDataValue('basePrice') || 0;
    const kkAmount = (plan.getDataValue('pricePerKk') || 0) * kkCount;
    const subtotal = parseFloat(baseAmount.toString()) + parseFloat(kkAmount.toString());

    let taxPercentage = 10;
    try {
      const taxSetting = await SystemSetting.findOne({ where: { key: 'TAX_PERCENTAGE' } });
      if (taxSetting) taxPercentage = parseFloat(taxSetting.getDataValue('value') || '10');
    } catch (err) {}
    const taxAmount = (subtotal * taxPercentage) / 100;
    const totalAmount = subtotal + taxAmount;

    const dueDate = addJakartaDays(new Date(), 3); // 3 days to pay in Asia/Jakarta

    let invoice;
    const requestedInvoiceId = req.body?.invoiceId;
    let existingUnpaidInvoice = null;
    if (requestedInvoiceId) {
      existingUnpaidInvoice = await Invoice.findOne({
        where: { id: requestedInvoiceId, villageId, status: 'UNPAID' }
      });
    }
    if (!existingUnpaidInvoice) {
      existingUnpaidInvoice = await Invoice.findOne({
        where: { villageId, status: 'UNPAID' },
        order: [['createdAt', 'DESC']]
      });
    }

    const resolvedPlanId = plan.getDataValue('id');

    if (existingUnpaidInvoice) {
      try {
        await existingUnpaidInvoice.update({
          baseAmount,
          kkAmount,
          totalAmount,
          taxAmount,
          taxPercentage,
          kkCount,
          dueDate,
          planId: resolvedPlanId,
          planName: plan.getDataValue('name'),
          durationMonths: plan.getDataValue('durationMonths') || 1,
          durationUnit: plan.getDataValue('durationUnit') || 'MONTHLY',
        });
        invoice = existingUnpaidInvoice;
      } catch (updateErr: any) {
        console.warn('Fallback update existing invoice in orderPlan:', updateErr.message);
        try {
          await existingUnpaidInvoice.update({
            baseAmount,
            kkAmount,
            totalAmount,
            taxAmount,
            taxPercentage,
            kkCount,
            dueDate,
            planName: plan.getDataValue('name'),
            durationMonths: plan.getDataValue('durationMonths') || 1,
            durationUnit: plan.getDataValue('durationUnit') || 'MONTHLY',
          } as any);
          invoice = existingUnpaidInvoice;
        } catch (err2: any) {
          await existingUnpaidInvoice.update({
            baseAmount,
            kkAmount,
            totalAmount,
            kkCount,
            dueDate,
          } as any);
          invoice = existingUnpaidInvoice;
        }
      }
    } else {
      try {
        invoice = await Invoice.create({
          villageId,
          baseAmount,
          kkAmount,
          totalAmount,
          taxAmount,
          taxPercentage,
          kkCount,
          status: 'UNPAID',
          dueDate,
          planId: resolvedPlanId,
          planName: plan.getDataValue('name'),
          durationMonths: plan.getDataValue('durationMonths') || 1,
          durationUnit: plan.getDataValue('durationUnit') || 'MONTHLY',
        });
      } catch (createErr: any) {
        console.warn('Fallback Invoice.create 1 (without planId) in orderPlan:', createErr.message);
        try {
          invoice = await Invoice.create({
            villageId,
            baseAmount,
            kkAmount,
            totalAmount,
            taxAmount,
            taxPercentage,
            kkCount,
            status: 'UNPAID',
            dueDate,
            planName: plan.getDataValue('name'),
            durationMonths: plan.getDataValue('durationMonths') || 1,
            durationUnit: plan.getDataValue('durationUnit') || 'MONTHLY',
          } as any);
        } catch (err2: any) {
          console.warn('Fallback Invoice.create 2 (minimal day 1 columns) in orderPlan:', err2.message);
          invoice = await Invoice.create({
            villageId,
            baseAmount,
            kkAmount,
            totalAmount,
            kkCount,
            status: 'UNPAID',
            dueDate,
          } as any);
        }
      }
    }

    res.json({ success: true, data: invoice });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const uploadPaymentProof = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { paymentProof, payerUid: bodyPayerUid, payerName: bodyPayerName } = req.body;
    
    const invoice = await Invoice.findByPk(id as string);
    if (!invoice) { res.status(404).json({ success: false, message: 'Invoice not found' }); return; }

    const villageId = invoice.getDataValue('villageId');
    await invoice.update({ paymentProof, status: 'PENDING_VERIFICATION' });

    const village = await Village.findByPk(villageId);
    const villageName = village?.getDataValue('name') || villageId;
    const payerUid = req.firebaseUser?.uid || bodyPayerUid || null;

    await notifySaasPaymentSubmitted({
      invoiceId: invoice.getDataValue('id'),
      villageId,
      villageName,
      planName: invoice.getDataValue('planName'),
      durationMonths: invoice.getDataValue('durationMonths'),
      totalAmount: Number(invoice.getDataValue('totalAmount')) || 0,
      payerUid,
      payerName: bodyPayerName || null
    });

    res.json({ success: true, data: invoice });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ==========================================
// 5. System Settings
// ==========================================
export const getSaasSettings = async (req: Request, res: Response): Promise<void> => {
  try {
    const settings = await SystemSetting.findAll();
    res.json({ success: true, data: settings });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const updateSaasSettings = async (req: Request, res: Response): Promise<void> => {
  try {
    const { bankAccountInfo, taxPercentage, TAX_PERCENTAGE } = req.body;
    
    if (bankAccountInfo !== undefined) {
      const [setting, created] = await SystemSetting.findOrCreate({
        where: { key: 'BANK_ACCOUNT_INFO' },
        defaults: { value: bankAccountInfo, description: 'Informasi Rekening Bank Pembayaran' }
      });
      if (!created) {
        await setting.update({ value: bankAccountInfo });
      }
    }

    const taxVal = taxPercentage !== undefined ? taxPercentage : TAX_PERCENTAGE;
    if (taxVal !== undefined) {
      const [setting, created] = await SystemSetting.findOrCreate({
        where: { key: 'TAX_PERCENTAGE' },
        defaults: { value: String(taxVal), description: 'Persentase Pajak (PPN) Tagihan' }
      });
      if (!created) {
        await setting.update({ value: String(taxVal) });
      }
    }
    
    const allSettings = await SystemSetting.findAll();
    res.json({ success: true, data: allSettings });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ==========================================
// 6. Pembersihan Desa Expired / Suspended (Beserta Semua Tabel Terkait)
// ==========================================

const getSuperAdminEmail = () => (process.env.SUPERADMIN_EMAIL || 'appsbeem@gmail.com').toLowerCase();

async function getExpiredOrSuspendedCandidates() {
  const now = new Date();
  let primaryVillageId = 'village_001';
  try {
    const waVillageSetting = await SystemSetting.findOne({ where: { key: 'WA_GROUP_VILLAGE_ID' } });
    if (waVillageSetting && waVillageSetting.getDataValue('value')) {
      primaryVillageId = String(waVillageSetting.getDataValue('value')).trim();
    }
  } catch (_) {}

  const villages = await Village.findAll({
    include: [
      {
        model: VillageSubscription,
        as: 'subscriptions',
        required: false,
        include: [{ model: SubscriptionPlan, as: 'plan', attributes: ['id', 'name'] }],
      },
    ],
    order: [['createdAt', 'ASC']],
  });

  const candidates: Array<{
    villageId: string;
    name: string;
    uniqueCode: string;
    planName: string;
    status: string;
    reason: string;
    endDate: string | null;
    expiredDays: number;
    userCount: number;
    jimpitanCount: number;
    isProtected: boolean;
  }> = [];

  for (const v of villages as any[]) {
    const vId = String(v.getDataValue('id') || '').trim();
    if (!vId) continue;

    const subs = Array.isArray(v.subscriptions) ? [...v.subscriptions] : [];
    if (subs.length === 0) continue;

    // Ambil subscription terbaru (id terbesar)
    subs.sort((a: any, b: any) => Number(b.getDataValue('id') || 0) - Number(a.getDataValue('id') || 0));
    const latestSub = subs[0];

    const subStatus = String(latestSub.getDataValue('status') || '').toUpperCase();
    const endRaw = latestSub.getDataValue('endDate');
    const endDate = endRaw ? new Date(endRaw) : null;
    const isPastEndDate = endDate !== null && endDate.getTime() < now.getTime();
    const isSuspendedOrCanceled = subStatus === 'SUSPENDED' || subStatus === 'CANCELED';

    if (!isSuspendedOrCanceled && !isPastEndDate) {
      continue;
    }

    const expiredDays = endDate
      ? Math.max(0, Math.floor((now.getTime() - endDate.getTime()) / (1000 * 60 * 60 * 24)))
      : 0;

    let reason = 'EXPIRED';
    if (subStatus === 'SUSPENDED') reason = 'SUSPENDED';
    else if (subStatus === 'CANCELED') reason = 'CANCELED';

    const userCount = await User.count({ where: { villageId: vId } });
    const jimpitanCount = await JimpitanHistory.count({ where: { villageId: vId } });
    const isProtected = vId === primaryVillageId || vId === 'village_001';

    candidates.push({
      villageId: vId,
      name: String(v.getDataValue('name') || vId),
      uniqueCode: String(v.getDataValue('uniqueCode') || '-'),
      planName: latestSub.plan ? String(latestSub.plan.getDataValue('name') || '-') : '-',
      status: subStatus || 'EXPIRED',
      reason,
      endDate: endDate ? endDate.toISOString() : null,
      expiredDays,
      userCount,
      jimpitanCount,
      isProtected,
    });
  }

  return candidates;
}

async function purgeVillageAllTables(villageId: string): Promise<{ villageName: string; deletedUsers: number }> {
  const village = await Village.findByPk(villageId);
  if (!village) {
    throw new Error(`Desa ${villageId} tidak ditemukan`);
  }

  const villageName = String(village.getDataValue('name') || villageId);
  const villageUniqueCode = village.getDataValue('uniqueCode') ? String(village.getDataValue('uniqueCode')).trim() : null;
  const adminEmail = getSuperAdminEmail();

  // Ambil semua UID user desa ini (kecualikan Super Admin agar tidak pernah terhapus)
  const villageUsers = await User.findAll({
    where: {
      [Op.or]: [
        { villageId },
        ...(villageUniqueCode ? [{ uniqueCode: villageUniqueCode }] : []),
      ],
    },
    attributes: ['uid', 'email'],
  });

  const deletableUids = villageUsers
    .filter((u: any) => String(u.getDataValue('email') || '').toLowerCase() !== adminEmail)
    .map((u: any) => u.getDataValue('uid'))
    .filter(Boolean);

  await sequelize.transaction(async (t) => {
    await sequelize.query('SET FOREIGN_KEY_CHECKS = 0;', { transaction: t });
    try {
      // 1. Group Read States
      await GroupReadState.destroy({
        where: {
          [Op.or]: [
            { roomId: `GROUP_${villageId}` },
            ...(deletableUids.length > 0 ? [{ userId: { [Op.in]: deletableUids } }] : []),
          ],
        },
        transaction: t,
      });

      // 2. Chat Messages
      await ChatMessage.destroy({
        where: {
          [Op.or]: [
            { villageId },
            { roomId: `GROUP_${villageId}` },
            ...(deletableUids.length > 0
              ? [
                  { senderUid: { [Op.in]: deletableUids } },
                  { receiverUid: { [Op.in]: deletableUids } },
                ]
              : []),
          ],
        },
        transaction: t,
      });

      // 3. Jimpitan History
      await JimpitanHistory.destroy({ where: { villageId }, transaction: t });

      // 4. Dues Journal
      await DuesJournal.destroy({ where: { villageId }, transaction: t });

      // 5. Inventory Loans & Items
      await InventoryLoan.destroy({ where: { villageId }, transaction: t });
      await InventoryItem.destroy({ where: { villageId }, transaction: t });

      // 6. Exemptions & Tariffs
      await Exemption.destroy({ where: { villageId }, transaction: t });
      await Tariff.destroy({ where: { villageId }, transaction: t });

      // 7. Schedules
      await Schedule.destroy({ where: { villageId }, transaction: t });

      // 8. Slides, Announcements, Emergency Contacts, Citizen Reports & Letter Requests
      await Slide.destroy({ where: { villageId }, transaction: t });
      await Announcement.destroy({ where: { villageId }, transaction: t });
      await EmergencyContact.destroy({ where: { villageId }, transaction: t });
      await CitizenReport.destroy({ where: { villageId }, transaction: t });
      await LetterRequest.destroy({ where: { villageId }, transaction: t });
      await ScheduleSwap.destroy({ where: { villageId }, transaction: t });

      // 9. Menus
      await Menu.destroy({ where: { villageId }, transaction: t });

      // 10. Roles
      await Role.destroy({
        where: {
          [Op.or]: [
            { villageId },
            ...(deletableUids.length > 0 ? [{ userId: { [Op.in]: deletableUids } }] : []),
          ],
        },
        transaction: t,
      });

      // 11. SaaS Invoices & Village Subscriptions
      await Invoice.destroy({ where: { villageId }, transaction: t });
      await VillageSubscription.destroy({ where: { villageId }, transaction: t });

      // 12. WA Blast History
      await WaBlastHistory.destroy({ where: { villageId }, transaction: t });

      // 13. Activity Logs milik desa ini
      try {
        await ActivityLog.destroy({ where: { villageId }, transaction: t });
      } catch (_) {}

      // 14. Users (hanya UID yang boleh dihapus, lindungi akun Super Admin)
      if (deletableUids.length > 0) {
        await User.destroy({
          where: { uid: { [Op.in]: deletableUids } },
          transaction: t,
        });
      }

      // 15. Villages
      await village.destroy({ transaction: t });
    } finally {
      await sequelize.query('SET FOREIGN_KEY_CHECKS = 1;', { transaction: t });
    }
  });

  return { villageName, deletedUsers: deletableUids.length };
}

export const previewExpiredSuspendedVillages = async (req: Request, res: Response): Promise<void> => {
  try {
    const candidates = await getExpiredOrSuspendedCandidates();
    res.json({
      success: true,
      total: candidates.length,
      data: candidates,
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const cleanupExpiredSuspendedVillages = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const requestedIds: string[] | null = Array.isArray(req.body?.villageIds)
      ? req.body.villageIds.map((id: any) => String(id).trim()).filter(Boolean)
      : null;

    const candidates = await getExpiredOrSuspendedCandidates();
    const candidateMap = new Map(candidates.map((c) => [c.villageId, c]));

    const targets = requestedIds
      ? requestedIds
          .map((id) => candidateMap.get(id))
          .filter((c): c is NonNullable<typeof c> => !!c && !c.isProtected)
      : candidates.filter((c) => !c.isProtected);

    if (targets.length === 0) {
      res.json({
        success: true,
        message: 'Tidak ada desa berstatus Expired / Suspended yang perlu dibersihkan.',
        data: { deletedCount: 0, deletedVillages: [], errors: [] },
      });
      return;
    }

    const deletedVillages: Array<{ villageId: string; name: string; status: string; deletedUsers: number }> = [];
    const errors: Array<{ villageId: string; error: string }> = [];

    for (const target of targets) {
      try {
        const result = await purgeVillageAllTables(target.villageId);
        deletedVillages.push({
          villageId: target.villageId,
          name: result.villageName,
          status: target.reason,
          deletedUsers: result.deletedUsers,
        });
      } catch (err: any) {
        errors.push({ villageId: target.villageId, error: err?.message || String(err) });
      }
    }

    if (deletedVillages.length > 0) {
      await logActivity({
        villageId: null,
        userId: req.firebaseUser?.uid || 'SUPER_ADMIN',
        userName: 'Super Admin',
        userEmail: req.firebaseUser?.email || getSuperAdminEmail(),
        userRole: 'SUPER_ADMIN',
        action: 'CLEANUP_EXPIRED_VILLAGES',
        description: `Pembersihan permanen ${deletedVillages.length} desa Expired/Suspended beserta seluruh tabel terkait: ${deletedVillages.map((d) => `${d.name} (${d.deletedUsers} warga)`).join(', ')}`,
        details: { deletedVillages, errors },
        req,
      });
    }

    res.json({
      success: true,
      message: `${deletedVillages.length} desa Expired/Suspended beserta seluruh data terkait berhasil dibersihkan permanen.`,
      data: {
        deletedCount: deletedVillages.length,
        deletedVillages,
        errors,
      },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};
