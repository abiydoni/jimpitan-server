"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.updateSaasSettings = exports.getSaasSettings = exports.uploadPaymentProof = exports.orderPlan = exports.getVillageInvoice = exports.deleteInvoice = exports.resendInvoiceNotification = exports.rejectPayment = exports.approvePayment = exports.getAllInvoices = exports.updateSubscription = exports.assignSubscription = exports.getVillageSubscription = exports.getVillageSubscriptions = exports.deletePlan = exports.updatePlan = exports.createPlan = exports.getPlans = void 0;
const models_1 = require("../models");
const sequelize_1 = require("sequelize");
const jakartaTime_1 = require("../utils/jakartaTime");
const notificationHelper_1 = require("../utils/notificationHelper");
// ==========================================
// 1. Subscription Plan CRUD
// ==========================================
const getPlans = async (req, res) => {
    try {
        const plans = await models_1.SubscriptionPlan.findAll();
        // Urutkan dari masa paket terendah (ascending)
        plans.sort((a, b) => {
            const getMonths = (p) => {
                const m = Number(p.getDataValue('durationMonths')) || 1;
                const u = String(p.getDataValue('durationUnit')).toUpperCase();
                if (u.includes('YEAR') || u.includes('TAHUN'))
                    return m * 12;
                if (u.includes('WEEK') || u.includes('MINGGU'))
                    return m * 0.25;
                return m;
            };
            return getMonths(a) - getMonths(b);
        });
        let taxPercentage = 10;
        try {
            const taxSetting = await models_1.SystemSetting.findOne({ where: { key: 'TAX_PERCENTAGE' } });
            if (taxSetting)
                taxPercentage = parseFloat(taxSetting.getDataValue('value') || '10');
        }
        catch (err) {
            console.error('Failed to fetch TAX_PERCENTAGE setting:', err);
        }
        res.json({ success: true, data: plans, taxPercentage });
    }
    catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};
exports.getPlans = getPlans;
const createPlan = async (req, res) => {
    try {
        const { name, basePrice, pricePerKk, maxKk, features, durationMonths, durationUnit } = req.body;
        const plan = await models_1.SubscriptionPlan.create({ name, basePrice, pricePerKk: pricePerKk || 0, maxKk, features, durationMonths: durationMonths || 1, durationUnit: durationUnit || 'MONTHLY' });
        res.status(201).json({ success: true, data: plan });
    }
    catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};
exports.createPlan = createPlan;
const updatePlan = async (req, res) => {
    try {
        const { id } = req.params;
        const plan = await models_1.SubscriptionPlan.findByPk(id);
        if (!plan) {
            res.status(404).json({ success: false, message: 'Plan not found' });
            return;
        }
        await plan.update(req.body);
        res.json({ success: true, data: plan });
    }
    catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};
exports.updatePlan = updatePlan;
const deletePlan = async (req, res) => {
    try {
        const { id } = req.params;
        const plan = await models_1.SubscriptionPlan.findByPk(id);
        if (!plan) {
            res.status(404).json({ success: false, message: 'Plan not found' });
            return;
        }
        await plan.destroy();
        res.json({ success: true, message: 'Plan deleted successfully' });
    }
    catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};
exports.deletePlan = deletePlan;
// ==========================================
// 2. Village Subscription Management
// ==========================================
const getVillageSubscriptions = async (req, res) => {
    try {
        const subs = await models_1.VillageSubscription.findAll({
            include: [
                { model: models_1.Village, as: 'village', attributes: ['name', 'uniqueCode'] },
                { model: models_1.SubscriptionPlan, as: 'plan', attributes: ['name', 'basePrice', 'pricePerKk'] }
            ]
        });
        res.json({ success: true, data: subs });
    }
    catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};
exports.getVillageSubscriptions = getVillageSubscriptions;
const getVillageSubscription = async (req, res) => {
    try {
        const { villageId } = req.params;
        const sub = await models_1.VillageSubscription.findOne({
            where: { villageId: villageId },
            include: [
                { model: models_1.Village, as: 'village', attributes: ['name', 'uniqueCode'] },
                { model: models_1.SubscriptionPlan, as: 'plan', attributes: ['name', 'basePrice', 'pricePerKk'] }
            ]
        });
        if (!sub) {
            res.status(404).json({ success: false, message: 'Subscription not found' });
            return;
        }
        res.json({ success: true, data: sub });
    }
    catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};
exports.getVillageSubscription = getVillageSubscription;
const assignSubscription = async (req, res) => {
    try {
        const { villageId, planId, months } = req.body;
        let sub = await models_1.VillageSubscription.findOne({ where: { villageId } });
        if (sub) {
            const currentEndDate = sub.getDataValue('endDate');
            const isStillActive = currentEndDate && new Date(currentEndDate) > new Date();
            const startDate = isStillActive ? sub.getDataValue('startDate') : new Date();
            const baseDate = isStillActive ? new Date(currentEndDate) : new Date();
            const newEndDate = (0, jakartaTime_1.addJakartaMonths)(baseDate, months || 1);
            await sub.update({ planId, status: 'ACTIVE', startDate, endDate: newEndDate });
        }
        else {
            const startDate = new Date();
            const endDate = (0, jakartaTime_1.addJakartaMonths)(startDate, months || 1);
            sub = await models_1.VillageSubscription.create({ villageId, planId, status: 'ACTIVE', startDate, endDate });
        }
        res.json({ success: true, data: sub });
    }
    catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};
exports.assignSubscription = assignSubscription;
const updateSubscription = async (req, res) => {
    try {
        const { villageId } = req.params;
        const { planId, status, endDate } = req.body;
        let sub = await models_1.VillageSubscription.findOne({ where: { villageId } });
        if (!sub) {
            sub = await models_1.VillageSubscription.create({ villageId, planId, status, startDate: new Date(), endDate });
        }
        else {
            await sub.update({ planId, status, endDate });
        }
        res.json({ success: true, data: sub });
    }
    catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};
exports.updateSubscription = updateSubscription;
// ==========================================
// 3. Invoices Management
// ==========================================
const getAllInvoices = async (req, res) => {
    try {
        const invoices = await models_1.Invoice.findAll({
            include: [{ model: models_1.Village, as: 'village', attributes: ['name'] }],
            order: [['createdAt', 'DESC']]
        });
        res.json({ success: true, data: invoices });
    }
    catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};
exports.getAllInvoices = getAllInvoices;
const approvePayment = async (req, res) => {
    try {
        const { id } = req.params;
        const invoice = await models_1.Invoice.findByPk(id);
        if (!invoice) {
            res.status(404).json({ success: false, message: 'Invoice not found' });
            return;
        }
        if (invoice.getDataValue('status') === 'PAID') {
            res.status(400).json({ success: false, message: 'Invoice sudah berstatus LUNAS.' });
            return;
        }
        const villageId = invoice.getDataValue('villageId');
        await invoice.update({ status: 'PAID' });
        // Perpanjang langganan desa sesuai durasi paket pada invoice
        let newEndDate = null;
        const sub = await models_1.VillageSubscription.findOne({ where: { villageId } });
        if (sub) {
            const monthsToAdd = parseInt(invoice.getDataValue('durationMonths')) || 1;
            newEndDate = (0, jakartaTime_1.addJakartaMonths)(new Date(sub.getDataValue('endDate')), monthsToAdd);
            await sub.update({ status: 'ACTIVE', endDate: newEndDate });
        }
        const village = await models_1.Village.findByPk(villageId);
        const villageName = village?.getDataValue('name') || villageId;
        await (0, notificationHelper_1.notifySaasPaymentVerified)({
            invoiceId: invoice.getDataValue('id'),
            villageId,
            villageName,
            planName: invoice.getDataValue('planName'),
            durationMonths: invoice.getDataValue('durationMonths'),
            totalAmount: Number(invoice.getDataValue('totalAmount')) || 0,
            newEndDate
        }, 'APPROVED');
        res.json({ success: true, message: 'Payment approved, subscription extended, notification sent.' });
    }
    catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};
exports.approvePayment = approvePayment;
const rejectPayment = async (req, res) => {
    try {
        const { id } = req.params;
        const invoice = await models_1.Invoice.findByPk(id);
        if (!invoice) {
            res.status(404).json({ success: false, message: 'Invoice not found' });
            return;
        }
        const villageId = invoice.getDataValue('villageId');
        // Kembalikan status ke UNPAID agar bisa upload ulang bukti, dan kosongkan paymentProof
        await invoice.update({ status: 'UNPAID', paymentProof: null });
        const village = await models_1.Village.findByPk(villageId);
        const villageName = village?.getDataValue('name') || villageId;
        await (0, notificationHelper_1.notifySaasPaymentVerified)({
            invoiceId: invoice.getDataValue('id'),
            villageId,
            villageName,
            planName: invoice.getDataValue('planName'),
            durationMonths: invoice.getDataValue('durationMonths'),
            totalAmount: Number(invoice.getDataValue('totalAmount')) || 0
        }, 'REJECTED');
        res.json({ success: true, message: 'Payment rejected, status changed back to UNPAID, notification sent.' });
    }
    catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};
exports.rejectPayment = rejectPayment;
const resendInvoiceNotification = async (req, res) => {
    try {
        const { id } = req.params;
        const invoice = await models_1.Invoice.findByPk(id);
        if (!invoice) {
            res.status(404).json({ success: false, message: 'Tagihan tidak ditemukan.' });
            return;
        }
        const villageId = invoice.getDataValue('villageId');
        const status = String(invoice.getDataValue('status') || 'UNPAID');
        const village = await models_1.Village.findByPk(villageId);
        const villageName = village?.getDataValue('name') || villageId;
        const sub = await models_1.VillageSubscription.findOne({ where: { villageId } });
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
            notifResult = await (0, notificationHelper_1.notifySaasPaymentVerified)(payload, 'APPROVED');
            statusLabel = 'LUNAS (Disetujui)';
        }
        else if (status === 'PENDING_VERIFICATION') {
            notifResult = await (0, notificationHelper_1.notifySaasPaymentSubmitted)(payload);
            statusLabel = 'Menunggu Verifikasi';
        }
        else {
            notifResult = await (0, notificationHelper_1.notifySaasInvoiceReminder)(payload);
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
    }
    catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};
exports.resendInvoiceNotification = resendInvoiceNotification;
const deleteInvoice = async (req, res) => {
    try {
        const { id } = req.params;
        const invoice = await models_1.Invoice.findByPk(id);
        if (!invoice) {
            res.status(404).json({ success: false, message: 'Invoice not found' });
            return;
        }
        await invoice.destroy();
        res.json({ success: true, message: 'Invoice deleted successfully.' });
    }
    catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};
exports.deleteInvoice = deleteInvoice;
// ==========================================
// 4. API Untuk Pengguna (Warga / RT)
// ==========================================
const getVillageInvoice = async (req, res) => {
    try {
        const { villageId } = req.params;
        const invoices = await models_1.Invoice.findAll({
            where: { villageId },
            order: [['createdAt', 'DESC']]
        });
        res.json({ success: true, data: invoices });
    }
    catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};
exports.getVillageInvoice = getVillageInvoice;
const orderPlan = async (req, res) => {
    try {
        const { villageId } = req.params;
        const { planId } = req.body;
        const plan = await models_1.SubscriptionPlan.findByPk(planId);
        if (!plan) {
            res.status(404).json({ success: false, message: 'Plan not found' });
            return;
        }
        const isTrialPlan = plan.getDataValue('name')?.toLowerCase().includes('trial') || (Number(plan.getDataValue('basePrice')) === 0 && Number(plan.getDataValue('pricePerKk')) === 0);
        if (isTrialPlan) {
            const existingSub = await models_1.VillageSubscription.findOne({ where: { villageId: villageId } });
            if (existingSub) {
                res.status(400).json({
                    success: false,
                    message: 'Paket Uji Coba Gratis (Trial 1 Bulan) hanya berlaku satu kali saat pendaftaran awal. Silakan pilih salah satu paket berbayar untuk melanjutkan layanan.'
                });
                return;
            }
        }
        const village = await models_1.Village.findByPk(villageId);
        if (!village) {
            res.status(404).json({ success: false, message: 'Village not found' });
            return;
        }
        // Count KK based on distinct familyId
        const kkCount = await models_1.User.count({
            where: { villageId, familyId: { [sequelize_1.Op.ne]: null } },
            col: 'familyId',
            distinct: true
        }) || 0;
        const baseAmount = plan.getDataValue('basePrice') || 0;
        const kkAmount = (plan.getDataValue('pricePerKk') || 0) * kkCount;
        const subtotal = parseFloat(baseAmount.toString()) + parseFloat(kkAmount.toString());
        let taxPercentage = 10;
        try {
            const taxSetting = await models_1.SystemSetting.findOne({ where: { key: 'TAX_PERCENTAGE' } });
            if (taxSetting)
                taxPercentage = parseFloat(taxSetting.getDataValue('value') || '10');
        }
        catch (err) { }
        const taxAmount = (subtotal * taxPercentage) / 100;
        const totalAmount = subtotal + taxAmount;
        const dueDate = (0, jakartaTime_1.addJakartaDays)(new Date(), 3); // 3 days to pay in Asia/Jakarta
        let invoice;
        const existingUnpaidInvoice = await models_1.Invoice.findOne({
            where: { villageId, status: 'UNPAID' },
            order: [['createdAt', 'DESC']]
        });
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
                    planName: plan.getDataValue('name'),
                    durationMonths: plan.getDataValue('durationMonths') || 1,
                    durationUnit: plan.getDataValue('durationUnit') || 'MONTHLY',
                });
                invoice = existingUnpaidInvoice;
            }
            catch (updateErr) {
                console.warn('Fallback update existing invoice in orderPlan:', updateErr.message);
                try {
                    await existingUnpaidInvoice.update({
                        baseAmount,
                        kkAmount,
                        totalAmount,
                        kkCount,
                        dueDate,
                        planName: plan.getDataValue('name'),
                        durationMonths: plan.getDataValue('durationMonths') || 1,
                        durationUnit: plan.getDataValue('durationUnit') || 'MONTHLY',
                    });
                    invoice = existingUnpaidInvoice;
                }
                catch (err2) {
                    await existingUnpaidInvoice.update({
                        baseAmount,
                        kkAmount,
                        totalAmount,
                        kkCount,
                        dueDate,
                    });
                    invoice = existingUnpaidInvoice;
                }
            }
        }
        else {
            try {
                invoice = await models_1.Invoice.create({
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
                });
            }
            catch (createErr) {
                console.warn('Fallback Invoice.create 1 (without tax) in orderPlan:', createErr.message);
                try {
                    invoice = await models_1.Invoice.create({
                        villageId,
                        baseAmount,
                        kkAmount,
                        totalAmount,
                        kkCount,
                        status: 'UNPAID',
                        dueDate,
                        planName: plan.getDataValue('name'),
                        durationMonths: plan.getDataValue('durationMonths') || 1,
                        durationUnit: plan.getDataValue('durationUnit') || 'MONTHLY',
                    });
                }
                catch (err2) {
                    console.warn('Fallback Invoice.create 2 (minimal day 1 columns) in orderPlan:', err2.message);
                    invoice = await models_1.Invoice.create({
                        villageId,
                        baseAmount,
                        kkAmount,
                        totalAmount,
                        kkCount,
                        status: 'UNPAID',
                        dueDate,
                    });
                }
            }
        }
        res.json({ success: true, data: invoice });
    }
    catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};
exports.orderPlan = orderPlan;
const uploadPaymentProof = async (req, res) => {
    try {
        const { id } = req.params;
        const { paymentProof, payerUid: bodyPayerUid, payerName: bodyPayerName } = req.body;
        const invoice = await models_1.Invoice.findByPk(id);
        if (!invoice) {
            res.status(404).json({ success: false, message: 'Invoice not found' });
            return;
        }
        const villageId = invoice.getDataValue('villageId');
        await invoice.update({ paymentProof, status: 'PENDING_VERIFICATION' });
        const village = await models_1.Village.findByPk(villageId);
        const villageName = village?.getDataValue('name') || villageId;
        const payerUid = req.firebaseUser?.uid || bodyPayerUid || null;
        await (0, notificationHelper_1.notifySaasPaymentSubmitted)({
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
    }
    catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};
exports.uploadPaymentProof = uploadPaymentProof;
// ==========================================
// 5. System Settings
// ==========================================
const getSaasSettings = async (req, res) => {
    try {
        const settings = await models_1.SystemSetting.findAll();
        res.json({ success: true, data: settings });
    }
    catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};
exports.getSaasSettings = getSaasSettings;
const updateSaasSettings = async (req, res) => {
    try {
        const { bankAccountInfo, taxPercentage, TAX_PERCENTAGE } = req.body;
        if (bankAccountInfo !== undefined) {
            const [setting, created] = await models_1.SystemSetting.findOrCreate({
                where: { key: 'BANK_ACCOUNT_INFO' },
                defaults: { value: bankAccountInfo, description: 'Informasi Rekening Bank Pembayaran' }
            });
            if (!created) {
                await setting.update({ value: bankAccountInfo });
            }
        }
        const taxVal = taxPercentage !== undefined ? taxPercentage : TAX_PERCENTAGE;
        if (taxVal !== undefined) {
            const [setting, created] = await models_1.SystemSetting.findOrCreate({
                where: { key: 'TAX_PERCENTAGE' },
                defaults: { value: String(taxVal), description: 'Persentase Pajak (PPN) Tagihan' }
            });
            if (!created) {
                await setting.update({ value: String(taxVal) });
            }
        }
        const allSettings = await models_1.SystemSetting.findAll();
        res.json({ success: true, data: allSettings });
    }
    catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};
exports.updateSaasSettings = updateSaasSettings;
