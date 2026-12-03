import { DataTypes, Model } from 'sequelize';
import { sequelize } from '../config/database';

// ---------------------------
// 1. Model Village (Desa)
// ---------------------------
export class Village extends Model {}
Village.init({
  id: { type: DataTypes.STRING(128), primaryKey: true },
  name: { type: DataTypes.STRING(255), allowNull: false },
  address: { type: DataTypes.TEXT, allowNull: true },
  uniqueCode: { type: DataTypes.STRING(50), unique: true, allowNull: true },
  config: { type: DataTypes.JSON, allowNull: true },
}, { sequelize, modelName: 'village', tableName: 'villages', timestamps: true });

// ===========================
// Import Modul SaaS Baru
// ===========================
export * from './SaaS';
import { SubscriptionPlan, VillageSubscription, Invoice } from './SaaS';

// ---------------------------
// 2. Model User
// ---------------------------
export class User extends Model {
  declare uid: string;
  declare name: string;
  declare email: string | null;
  declare photoUrl: string | null;
  declare foto: string | null;
  declare phoneNumber: string | null;
  declare agama: string | null;
  declare pekerjaan: string | null;
  declare status: string;
  declare villageId: string | null;
  declare familyId: string | null;
  declare nik: string | null;
  declare noKK: string | null;
  declare jenisKelamin: string | null;
  declare tempatLahir: string | null;
  declare tanggalLahir: string | null;
  declare statusHubungan: string | null;
  declare statusPerkawinan: string | null;
  declare statusHidup: string | null;
  declare alamat: string | null;
  declare uniqueCode: string | null;
  declare fcmToken: string | null;
  declare isOnline: boolean;
  declare lastSeen: Date | null;
}
User.init({
  uid: { type: DataTypes.STRING(128), primaryKey: true },
  name: { type: DataTypes.STRING(255), allowNull: false },
  email: { type: DataTypes.STRING(255), unique: true, allowNull: true },
  photoUrl: { type: DataTypes.TEXT('long'), allowNull: true },
  foto: { type: DataTypes.TEXT('long'), allowNull: true },
  phoneNumber: { type: DataTypes.STRING(20), allowNull: true },
  agama: { type: DataTypes.STRING(50), allowNull: true },
  pekerjaan: { type: DataTypes.STRING(100), allowNull: true },
  status: { type: DataTypes.STRING(50), defaultValue: 'INCOMPLETE' },
  villageId: { type: DataTypes.STRING(128), allowNull: true },
  familyId: { type: DataTypes.STRING(128), allowNull: true },
  nik: { type: DataTypes.STRING(50), allowNull: true },
  noKK: { type: DataTypes.STRING(50), allowNull: true },
  jenisKelamin: { type: DataTypes.STRING(20), allowNull: true },
  tempatLahir: { type: DataTypes.STRING(100), allowNull: true },
  tanggalLahir: { type: DataTypes.STRING(20), allowNull: true },
  statusHubungan: { type: DataTypes.STRING(50), allowNull: true },
  statusPerkawinan: { type: DataTypes.STRING(50), allowNull: true },
  statusHidup: { type: DataTypes.STRING(50), allowNull: true },
  alamat: { type: DataTypes.TEXT, allowNull: true },
  uniqueCode: { type: DataTypes.STRING(50), allowNull: true },
  fcmToken: { type: DataTypes.TEXT, allowNull: true },
  isOnline: { type: DataTypes.BOOLEAN, defaultValue: false },
  lastSeen: { type: DataTypes.DATE, allowNull: true },
}, { sequelize, modelName: 'user', tableName: 'users', timestamps: true });

// ---------------------------
// 3. Model Role (Jabatan)
// userId langsung di tabel roles (One-to-Many: User hasMany Role)
// ---------------------------
export class Role extends Model {}
Role.init({
  id: { type: DataTypes.STRING(128), primaryKey: true },
  name: { type: DataTypes.STRING(50), allowNull: false },
  userId: { type: DataTypes.STRING(128), allowNull: true },
  villageId: { type: DataTypes.STRING(128), allowNull: true },
}, { sequelize, modelName: 'role', tableName: 'roles', timestamps: true, updatedAt: false });

// UserRole adalah alias ke Role untuk backward compatibility
export class UserRole extends Model {}
UserRole.init({
  id: { type: DataTypes.STRING(128), primaryKey: true },
  name: { type: DataTypes.STRING(50), allowNull: false },
  userId: { type: DataTypes.STRING(128), allowNull: true },
  villageId: { type: DataTypes.STRING(128), allowNull: true },
}, { sequelize, modelName: 'userRoleAlias', tableName: 'roles', timestamps: true, updatedAt: false });

// ---------------------------
// 3. Model Menu
// ---------------------------
export class Menu extends Model {}
Menu.init({
  id: { type: DataTypes.STRING(50), primaryKey: true },
  label: { type: DataTypes.STRING(255), allowNull: true },
  icon: { type: DataTypes.STRING(100), allowNull: true },
  order: { type: DataTypes.INTEGER, defaultValue: 99 },
  position: { type: DataTypes.STRING(50), defaultValue: 'grid' },
  isCore: { type: DataTypes.BOOLEAN, defaultValue: false },
  isActive: { type: DataTypes.BOOLEAN, defaultValue: true },
  description: { type: DataTypes.TEXT, allowNull: true },
  villageId: { type: DataTypes.STRING(128), allowNull: true }, // [BARU] Menambahkan villageId
}, { sequelize, modelName: 'menu', tableName: 'menus', timestamps: true });

// ---------------------------
// 4. Model ChatMessage
// ---------------------------
export class ChatMessage extends Model {
  declare id: string;
  declare roomId: string | null;
  declare senderUid: string;
  declare senderName: string | null;
  declare receiverUid: string | null;
  declare message: string;
  declare isRead: boolean;
  declare isDeleted: boolean;
  declare isEdited: boolean;
  declare villageId: string;
  declare replyToId: string | null;
  declare replyToMessage: string | null;
  declare replyToSenderName: string | null;
  declare isForwarded: boolean;
}
ChatMessage.init({
  id: { type: DataTypes.STRING(128), primaryKey: true },
  roomId: { type: DataTypes.STRING(128), allowNull: true },
  senderUid: { type: DataTypes.STRING(128), allowNull: false },
  senderName: { type: DataTypes.STRING(255), allowNull: true },
  receiverUid: { type: DataTypes.STRING(128), allowNull: true },
  message: { type: DataTypes.TEXT, allowNull: false },
  isRead: { type: DataTypes.BOOLEAN, defaultValue: false },
  isDeleted: { type: DataTypes.BOOLEAN, defaultValue: false },
  isEdited: { type: DataTypes.BOOLEAN, defaultValue: false },
  villageId: { type: DataTypes.STRING(128), allowNull: true }, // Nullable agar Super Admin bisa kirim pesan lintas desa
  replyToId: { type: DataTypes.STRING(128), allowNull: true },
  replyToMessage: { type: DataTypes.TEXT, allowNull: true },
  replyToSenderName: { type: DataTypes.STRING(255), allowNull: true },
  isForwarded: { type: DataTypes.BOOLEAN, defaultValue: false },
}, { sequelize, modelName: 'chatMessage', tableName: 'chat_messages', timestamps: true });

// ---------------------------
// 4b. Model GroupReadState
// ---------------------------
export class GroupReadState extends Model {
  declare id: string;
  declare userId: string;
  declare roomId: string;
  declare lastReadAt: Date;
}
GroupReadState.init({
  id: { type: DataTypes.STRING(255), primaryKey: true },
  userId: { type: DataTypes.STRING(128), allowNull: false },
  roomId: { type: DataTypes.STRING(128), allowNull: false },
  lastReadAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
}, { sequelize, modelName: 'groupReadState', tableName: 'group_read_states', timestamps: true });

// ---------------------------
// 5. Model Slide (Banner)
// ---------------------------
export class Slide extends Model {}
Slide.init({
  id: { type: DataTypes.STRING(128), primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  title: { type: DataTypes.STRING(255), allowNull: true },
  subtitle: { type: DataTypes.TEXT, allowNull: true },
  type: { type: DataTypes.STRING(50), defaultValue: 'INFO' },
  imageBase64: { type: DataTypes.TEXT('long'), allowNull: true },
  textColor: { type: DataTypes.STRING(20), defaultValue: '#FFFFFF' },
  value: { type: DataTypes.STRING(255), allowNull: true },
  status: { type: DataTypes.STRING(50), allowNull: true },
  villageId: { type: DataTypes.STRING(128), allowNull: true }, // [BARU] Banner spesifik per desa
}, { sequelize, modelName: 'slide', tableName: 'slides', timestamps: true });

// ---------------------------
// 6. Model Schedule (Jadwal)
// ---------------------------
export class Schedule extends Model {}
Schedule.init({
  nik: { type: DataTypes.STRING(50), primaryKey: true },
  namaLengkap: { type: DataTypes.STRING(255), allowNull: false },
  hari: { type: DataTypes.STRING(50), allowNull: false },
  villageId: { type: DataTypes.STRING(128), allowNull: false },
}, { sequelize, modelName: 'schedule', tableName: 'schedules', timestamps: true });

// ---------------------------
// 7. Model Tariff & Exemption
// ---------------------------
export class Tariff extends Model {}
Tariff.init({
  id: { type: DataTypes.STRING(128), primaryKey: true },
  name: { type: DataTypes.STRING(255), allowNull: false },
  amount: { type: DataTypes.INTEGER, allowNull: false },
  type: { type: DataTypes.STRING(50), allowNull: false },
  isActive: { type: DataTypes.BOOLEAN, defaultValue: true },
  villageId: { type: DataTypes.STRING(128), allowNull: false },
  allowedRoles: { type: DataTypes.JSON, allowNull: true },
}, { sequelize, modelName: 'tariff', tableName: 'tariffs', timestamps: true });

export class Exemption extends Model {}
Exemption.init({
  id: { type: DataTypes.STRING(128), primaryKey: true },
  kkId: { type: DataTypes.STRING(128), allowNull: false },
  kkName: { type: DataTypes.STRING(255), allowNull: false },
  tariffId: { type: DataTypes.STRING(128), allowNull: false },
  tariffName: { type: DataTypes.STRING(255), allowNull: true },
  reason: { type: DataTypes.TEXT, allowNull: true },
  startDate: { type: DataTypes.DATEONLY, allowNull: true },
  endDate: { type: DataTypes.DATEONLY, allowNull: true },
  villageId: { type: DataTypes.STRING(128), allowNull: false },
}, { sequelize, modelName: 'exemption', tableName: 'exemptions', timestamps: true, updatedAt: false });

// ---------------------------
// 8. Model Inventory
// ---------------------------
export class InventoryItem extends Model {}
InventoryItem.init({
  id: { type: DataTypes.STRING(128), primaryKey: true },
  name: { type: DataTypes.STRING(255), allowNull: false },
  stock: { type: DataTypes.INTEGER, defaultValue: 0 },
  fee: { type: DataTypes.INTEGER, defaultValue: 0 },
  villageId: { type: DataTypes.STRING(128), allowNull: false },
}, { sequelize, modelName: 'inventoryItem', tableName: 'inventory_items', timestamps: true });

export class InventoryLoan extends Model {}
InventoryLoan.init({
  id: { type: DataTypes.STRING(128), primaryKey: true },
  itemId: { type: DataTypes.STRING(128), allowNull: false },
  itemName: { type: DataTypes.STRING(255), allowNull: true },
  borrowerName: { type: DataTypes.STRING(255), allowNull: false },
  quantity: { type: DataTypes.INTEGER, allowNull: false },
  days: { type: DataTypes.INTEGER, defaultValue: 1 },
  feeTotal: { type: DataTypes.INTEGER, defaultValue: 0 },
  status: { type: DataTypes.STRING(50), defaultValue: 'DIPINJAM' },
  villageId: { type: DataTypes.STRING(128), allowNull: false },
}, { sequelize, modelName: 'inventoryLoan', tableName: 'inventory_loans', timestamps: true });

// ---------------------------
// 9. Model Dues Journal (Jurnal Iuran)
// ---------------------------
export class DuesJournal extends Model {}
DuesJournal.init({
  id: { type: DataTypes.STRING(128), primaryKey: true },
  villageId: { type: DataTypes.STRING(128), allowNull: false },
  kkId: { type: DataTypes.STRING(128), allowNull: true },
  amount: { type: DataTypes.INTEGER, allowNull: false },
  journalType: { type: DataTypes.STRING(50), allowNull: true }, // IURAN, UMUM, SEWA_INVENTARIS
  type: { type: DataTypes.STRING(50), allowNull: true }, // Pemasukan, Pengeluaran
  description: { type: DataTypes.TEXT, allowNull: true },
  tariffId: { type: DataTypes.STRING(128), allowNull: true },
  recordedBy: { type: DataTypes.STRING(128), allowNull: true },
  date: { type: DataTypes.DATEONLY, allowNull: true },
  period: { type: DataTypes.STRING(50), allowNull: true },
  timestamp: { type: DataTypes.STRING(128), allowNull: true },
  paidDates: { type: DataTypes.JSON, allowNull: true },
}, { sequelize, modelName: 'duesJournal', tableName: 'dues_journals', timestamps: true, updatedAt: false });

// ---------------------------
// 10. Model Jimpitan History
// ---------------------------
export class JimpitanHistory extends Model {}
JimpitanHistory.init({
  id: { type: DataTypes.STRING(128), primaryKey: true },
  villageId: { type: DataTypes.STRING(128), allowNull: false },
  schedulesNik: { type: DataTypes.STRING(50), allowNull: true },
  amountCollected: { type: DataTypes.INTEGER, allowNull: true, defaultValue: 0 },
  date: { type: DataTypes.DATEONLY, allowNull: true },
  kkId: { type: DataTypes.STRING(128), allowNull: true },
  name: { type: DataTypes.STRING(255), allowNull: true },
  amount: { type: DataTypes.INTEGER, allowNull: true, defaultValue: 0 },
  scannedBy: { type: DataTypes.STRING(128), allowNull: true },
  scannedByName: { type: DataTypes.STRING(128), allowNull: true },
  timestamp: { type: DataTypes.STRING(128), allowNull: true },
  type: { type: DataTypes.STRING(50), allowNull: true },
}, { sequelize, modelName: 'jimpitanHistory', tableName: 'jimpitan_history', timestamps: true, updatedAt: false });


// ---------------------------
// 9. Model SystemSetting
// ---------------------------
export class SystemSetting extends Model {}
SystemSetting.init({
  key: { type: DataTypes.STRING(100), primaryKey: true },
  value: { type: DataTypes.TEXT, allowNull: true },
  description: { type: DataTypes.STRING(255), allowNull: true },
}, { sequelize, modelName: 'systemSetting', tableName: 'system_settings', timestamps: true });

// ==========================================
// PENGATURAN RELASI (FOREIGN KEYS)
// ==========================================

// User milik Village
Village.hasMany(User, { foreignKey: 'villageId' });
User.belongsTo(Village, { foreignKey: 'villageId' });

// Role milik Village
Village.hasMany(Role, { foreignKey: 'villageId' });
Role.belongsTo(Village, { foreignKey: 'villageId' });

// ===========================
// Relasi Tabel SaaS
// ===========================
// Village - VillageSubscription
Village.hasMany(VillageSubscription, { foreignKey: 'villageId', as: 'subscriptions' });
VillageSubscription.belongsTo(Village, { foreignKey: 'villageId', as: 'village' });

// SubscriptionPlan - VillageSubscription
SubscriptionPlan.hasMany(VillageSubscription, { foreignKey: 'planId', as: 'villageSubscriptions' });
VillageSubscription.belongsTo(SubscriptionPlan, { foreignKey: 'planId', as: 'plan' });

// Village - Invoice
Village.hasMany(Invoice, { foreignKey: 'villageId', as: 'invoices' });
Invoice.belongsTo(Village, { foreignKey: 'villageId', as: 'village' });

// (Opsional) Sinkronisasi database
// Jika Anda ingin tabel otomatis dibuat jika belum ada, gunakan .sync()
// Jangan gunakan { force: true } di produksi!

// User hasMany Role (One-to-Many langsung, userId ada di tabel roles)
User.hasMany(Role, { foreignKey: 'userId', as: 'roles' });
Role.belongsTo(User, { foreignKey: 'userId' });

// Menu milik Village
Village.hasMany(Menu, { foreignKey: 'villageId' });
Menu.belongsTo(Village, { foreignKey: 'villageId' });

// ChatMessage terkait dengan Sender, Receiver, dan Village
// constraints: false agar SUPER_ADMIN (tidak ada di tabel users) bisa mengirim pesan
User.hasMany(ChatMessage, { as: 'SentMessages', foreignKey: 'senderUid', constraints: false });
User.hasMany(ChatMessage, { as: 'ReceivedMessages', foreignKey: 'receiverUid', constraints: false });
ChatMessage.belongsTo(User, { as: 'Sender', foreignKey: 'senderUid', constraints: false });
ChatMessage.belongsTo(User, { as: 'Receiver', foreignKey: 'receiverUid', constraints: false });

Village.hasMany(ChatMessage, { foreignKey: 'villageId', constraints: false });
ChatMessage.belongsTo(Village, { foreignKey: 'villageId', constraints: false }); // constraints: false agar tidak ada FK ke villages (Super Admin bisa kirim lintas desa)

// Slide milik Village
Village.hasMany(Slide, { foreignKey: 'villageId' });
Slide.belongsTo(Village, { foreignKey: 'villageId' });

// Schedule milik Village
Village.hasMany(Schedule, { foreignKey: 'villageId' });
Schedule.belongsTo(Village, { foreignKey: 'villageId' });

// Tariff milik Village
Village.hasMany(Tariff, { foreignKey: 'villageId' });
Tariff.belongsTo(Village, { foreignKey: 'villageId' });

// Exemption milik Tariff dan Village
Tariff.hasMany(Exemption, { foreignKey: 'tariffId' });
Exemption.belongsTo(Tariff, { foreignKey: 'tariffId' });

Village.hasMany(Exemption, { foreignKey: 'villageId' });
Exemption.belongsTo(Village, { foreignKey: 'villageId' });

// InventoryItem milik Village
Village.hasMany(InventoryItem, { foreignKey: 'villageId' });
InventoryItem.belongsTo(Village, { foreignKey: 'villageId' });

// InventoryLoan milik Village dan InventoryItem
Village.hasMany(InventoryLoan, { foreignKey: 'villageId' });
InventoryLoan.belongsTo(Village, { foreignKey: 'villageId' });

InventoryItem.hasMany(InventoryLoan, { foreignKey: 'itemId' });
InventoryLoan.belongsTo(InventoryItem, { foreignKey: 'itemId' });

// DuesJournal milik Village
Village.hasMany(DuesJournal, { foreignKey: 'villageId' });
DuesJournal.belongsTo(Village, { foreignKey: 'villageId' });

// JimpitanHistory milik Village
Village.hasMany(JimpitanHistory, { foreignKey: 'villageId' });
JimpitanHistory.belongsTo(Village, { foreignKey: 'villageId' });

// ---------------------------
// 11. Model WaBlastHistory (Riwayat Blasting WA)
// ---------------------------
export class WaBlastHistory extends Model {
  declare id: string;
  declare villageId: string | null;
  declare title: string;
  declare message: string;
  declare targetFilter: string;
  declare totalTarget: number;
  declare successCount: number;
  declare failedCount: number;
  declare details: any;
  declare sentBy: string | null;
}
WaBlastHistory.init({
  id: { type: DataTypes.STRING(128), primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  villageId: { type: DataTypes.STRING(128), allowNull: true },
  title: { type: DataTypes.STRING(255), allowNull: false },
  message: { type: DataTypes.TEXT, allowNull: false },
  targetFilter: { type: DataTypes.STRING(100), defaultValue: 'ALL_KK' },
  totalTarget: { type: DataTypes.INTEGER, defaultValue: 0 },
  successCount: { type: DataTypes.INTEGER, defaultValue: 0 },
  failedCount: { type: DataTypes.INTEGER, defaultValue: 0 },
  details: { type: DataTypes.JSON, allowNull: true },
  sentBy: { type: DataTypes.STRING(255), allowNull: true },
}, { sequelize, modelName: 'waBlastHistory', tableName: 'wa_blast_history', timestamps: true });

// WaBlastHistory milik Village
Village.hasMany(WaBlastHistory, { foreignKey: 'villageId', constraints: false });
WaBlastHistory.belongsTo(Village, { foreignKey: 'villageId', constraints: false });

// ---------------------------
// 12. Model ActivityLog (Log Audit Aktivitas Pengguna)
// ---------------------------
export class ActivityLog extends Model {
  declare id: string;
  declare villageId: string | null;
  declare userId: string | null;
  declare userName: string | null;
  declare userEmail: string | null;
  declare userRole: string | null;
  declare action: string;
  declare targetId: string | null;
  declare targetName: string | null;
  declare description: string;
  declare details: any;
  declare ip: string | null;
  declare userAgent: string | null;
  declare createdAt: Date;
  declare updatedAt: Date;
}
ActivityLog.init({
  id: { type: DataTypes.STRING(128), primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  villageId: { type: DataTypes.STRING(128), allowNull: true },
  userId: { type: DataTypes.STRING(128), allowNull: true },
  userName: { type: DataTypes.STRING(255), allowNull: true },
  userEmail: { type: DataTypes.STRING(255), allowNull: true },
  userRole: { type: DataTypes.STRING(100), allowNull: true },
  action: { type: DataTypes.STRING(100), allowNull: false },
  targetId: { type: DataTypes.STRING(128), allowNull: true },
  targetName: { type: DataTypes.STRING(255), allowNull: true },
  description: { type: DataTypes.TEXT, allowNull: false },
  details: { type: DataTypes.JSON, allowNull: true },
  ip: { type: DataTypes.STRING(50), allowNull: true },
  userAgent: { type: DataTypes.STRING(255), allowNull: true },
}, { sequelize, modelName: 'activityLog', tableName: 'activity_logs', timestamps: true });

// ActivityLog milik Village
Village.hasMany(ActivityLog, { foreignKey: 'villageId', constraints: false });
ActivityLog.belongsTo(Village, { foreignKey: 'villageId', constraints: false });

// ---------------------------
// 13. Model Announcement (Pengumuman & Agenda RT)
// ---------------------------
export class Announcement extends Model {
  declare id: string;
  declare villageId: string;
  declare title: string;
  declare content: string;
  declare category: string;
  declare eventDate: string | null;
  declare eventLocation: string | null;
  declare isPinned: boolean;
  declare createdByUid: string | null;
  declare createdByName: string | null;
}
Announcement.init({
  id: { type: DataTypes.STRING(128), primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  villageId: { type: DataTypes.STRING(128), allowNull: false },
  title: { type: DataTypes.STRING(255), allowNull: false },
  content: { type: DataTypes.TEXT, allowNull: false },
  category: { type: DataTypes.STRING(50), defaultValue: 'UMUM' },
  eventDate: { type: DataTypes.STRING(100), allowNull: true },
  eventLocation: { type: DataTypes.STRING(255), allowNull: true },
  isPinned: { type: DataTypes.BOOLEAN, defaultValue: false },
  createdByUid: { type: DataTypes.STRING(128), allowNull: true },
  createdByName: { type: DataTypes.STRING(255), allowNull: true },
}, { sequelize, modelName: 'announcement', tableName: 'announcements', timestamps: true });

Village.hasMany(Announcement, { foreignKey: 'villageId', constraints: false });
Announcement.belongsTo(Village, { foreignKey: 'villageId', constraints: false });

// ---------------------------
// 14. Model EmergencyContact (Kontak Penting & Darurat RT)
// ---------------------------
export class EmergencyContact extends Model {
  declare id: string;
  declare villageId: string;
  declare name: string;
  declare roleLabel: string | null;
  declare phone: string;
  declare category: string;
  declare notes: string | null;
  declare sortOrder: number;
}
EmergencyContact.init({
  id: { type: DataTypes.STRING(128), primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  villageId: { type: DataTypes.STRING(128), allowNull: false },
  name: { type: DataTypes.STRING(255), allowNull: false },
  roleLabel: { type: DataTypes.STRING(100), allowNull: true },
  phone: { type: DataTypes.STRING(50), allowNull: false },
  category: { type: DataTypes.STRING(50), defaultValue: 'RT' },
  notes: { type: DataTypes.STRING(255), allowNull: true },
  sortOrder: { type: DataTypes.INTEGER, defaultValue: 0 },
}, { sequelize, modelName: 'emergencyContact', tableName: 'emergency_contacts', timestamps: true });

Village.hasMany(EmergencyContact, { foreignKey: 'villageId', constraints: false });
EmergencyContact.belongsTo(Village, { foreignKey: 'villageId', constraints: false });

// ---------------------------
// 15. Model CitizenReport (Lapor Warga / Pengaduan & Aspirasi)
// ---------------------------
export class CitizenReport extends Model {
  declare id: string;
  declare villageId: string;
  declare reporterUid: string;
  declare reporterName: string;
  declare reporterAddress: string | null;
  declare category: string;
  declare title: string;
  declare description: string;
  declare location: string | null;
  declare photoBase64: string | null;
  declare status: string;
  declare adminResponse: string | null;
  declare handledByName: string | null;
  declare handledAt: Date | null;
}
CitizenReport.init({
  id: { type: DataTypes.STRING(128), primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  villageId: { type: DataTypes.STRING(128), allowNull: false },
  reporterUid: { type: DataTypes.STRING(128), allowNull: false },
  reporterName: { type: DataTypes.STRING(255), allowNull: false },
  reporterAddress: { type: DataTypes.STRING(255), allowNull: true },
  category: { type: DataTypes.STRING(50), defaultValue: 'FASILITAS' },
  title: { type: DataTypes.STRING(255), allowNull: false },
  description: { type: DataTypes.TEXT, allowNull: false },
  location: { type: DataTypes.STRING(255), allowNull: true },
  photoBase64: { type: DataTypes.TEXT('long'), allowNull: true },
  status: { type: DataTypes.STRING(30), defaultValue: 'MENUNGGU' },
  adminResponse: { type: DataTypes.TEXT, allowNull: true },
  handledByName: { type: DataTypes.STRING(255), allowNull: true },
  handledAt: { type: DataTypes.DATE, allowNull: true },
}, { sequelize, modelName: 'citizenReport', tableName: 'citizen_reports', timestamps: true });

Village.hasMany(CitizenReport, { foreignKey: 'villageId', constraints: false });
CitizenReport.belongsTo(Village, { foreignKey: 'villageId', constraints: false });

// ---------------------------
// 16. Model LetterRequest (Pengajuan Surat Pengantar RT Online)
// ---------------------------
export class LetterRequest extends Model {
  declare id: string;
  declare villageId: string;
  declare letterNumber: string | null;
  declare requesterUid: string;
  declare requesterName: string;
  declare nik: string | null;
  declare noKK: string | null;
  declare jenisKelamin: string | null;
  declare tempatTanggalLahir: string | null;
  declare agama: string | null;
  declare pekerjaan: string | null;
  declare alamat: string | null;
  declare letterType: string;
  declare purpose: string;
  declare notes: string | null;
  declare status: string;
  declare adminNotes: string | null;
  declare approvedByName: string | null;
  declare approvedAt: Date | null;
}
LetterRequest.init({
  id: { type: DataTypes.STRING(128), primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  villageId: { type: DataTypes.STRING(128), allowNull: false },
  letterNumber: { type: DataTypes.STRING(100), allowNull: true },
  requesterUid: { type: DataTypes.STRING(128), allowNull: false },
  requesterName: { type: DataTypes.STRING(255), allowNull: false },
  nik: { type: DataTypes.STRING(50), allowNull: true },
  noKK: { type: DataTypes.STRING(50), allowNull: true },
  jenisKelamin: { type: DataTypes.STRING(30), allowNull: true },
  tempatTanggalLahir: { type: DataTypes.STRING(150), allowNull: true },
  agama: { type: DataTypes.STRING(50), allowNull: true },
  pekerjaan: { type: DataTypes.STRING(100), allowNull: true },
  alamat: { type: DataTypes.TEXT, allowNull: true },
  letterType: { type: DataTypes.STRING(100), allowNull: false },
  purpose: { type: DataTypes.TEXT, allowNull: false },
  notes: { type: DataTypes.TEXT, allowNull: true },
  status: { type: DataTypes.STRING(30), defaultValue: 'MENUNGGU' },
  adminNotes: { type: DataTypes.TEXT, allowNull: true },
  approvedByName: { type: DataTypes.STRING(255), allowNull: true },
  approvedAt: { type: DataTypes.DATE, allowNull: true },
}, { sequelize, modelName: 'letterRequest', tableName: 'letter_requests', timestamps: true });

Village.hasMany(LetterRequest, { foreignKey: 'villageId', constraints: false });
LetterRequest.belongsTo(Village, { foreignKey: 'villageId', constraints: false });

// ---------------------------
// 17. Model ScheduleSwap (Izin / Tukar Jadwal Ronda)
// ---------------------------
export class ScheduleSwap extends Model {
  declare id: string;
  declare villageId: string;
  declare requesterUid: string;
  declare requesterName: string;
  declare type: string;
  declare dutyDate: string;
  declare shiftDay: string;
  declare replacementUid: string | null;
  declare replacementName: string | null;
  declare reason: string;
  declare status: string;
  declare adminNotes: string | null;
  declare handledByName: string | null;
}
ScheduleSwap.init({
  id: { type: DataTypes.STRING(128), primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  villageId: { type: DataTypes.STRING(128), allowNull: false },
  requesterUid: { type: DataTypes.STRING(128), allowNull: false },
  requesterName: { type: DataTypes.STRING(255), allowNull: false },
  type: { type: DataTypes.STRING(30), defaultValue: 'IZIN' },
  dutyDate: { type: DataTypes.STRING(30), allowNull: false },
  shiftDay: { type: DataTypes.STRING(30), allowNull: false },
  replacementUid: { type: DataTypes.STRING(128), allowNull: true },
  replacementName: { type: DataTypes.STRING(255), allowNull: true },
  reason: { type: DataTypes.TEXT, allowNull: false },
  status: { type: DataTypes.STRING(30), defaultValue: 'MENUNGGU' },
  adminNotes: { type: DataTypes.TEXT, allowNull: true },
  handledByName: { type: DataTypes.STRING(255), allowNull: true },
}, { sequelize, modelName: 'scheduleSwap', tableName: 'schedule_swaps', timestamps: true });

Village.hasMany(ScheduleSwap, { foreignKey: 'villageId', constraints: false });
ScheduleSwap.belongsTo(Village, { foreignKey: 'villageId', constraints: false });

export { sequelize };

