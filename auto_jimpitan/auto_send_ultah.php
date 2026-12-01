<?php
/**
 * Cron Multi-Desa: Ucapan Ulang Tahun Warga & Motivasi Harian
 *
 * - Mengirim ke Chat Grup Aplikasi (chat_messages + FCM) untuk SEMUA desa yang benar-benar aktif:
 *   • Jika ada warga aktif berulang tahun hari ini -> kirim ucapan ulang tahun.
 *   • Jika tidak ada yang berulang tahun -> kirim pesan motivasi harian dengan nama desa masing-masing.
 * - Mengirim ke WhatsApp Group HANYA untuk desa utama (WA_GROUP_VILLAGE_ID) jika diaktifkan.
 * - Dilengkapi proteksi isolasi ketat per villageId & anti-duplikasi harian.
 */
@ini_set('max_execution_time', '300');
@set_time_limit(300);
error_reporting(E_ALL);
ini_set('display_errors', 1);
date_default_timezone_set('Asia/Jakarta');

require_once __DIR__ . '/db.php';
require_once __DIR__ . '/get_konfigurasi.php';
require_once __DIR__ . '/village_helper.php';
require_once __DIR__ . '/send_to_chat.php';
require_once __DIR__ . '/ambil_data_ultah.php';

$waConfig           = get_wa_group_settings();
$primaryWaVillageId = trim((string)($waConfig['villageId'] ?? ''));
$isWaEnabled        = !empty($waConfig['isEnabled']);
$senderName         = 'Sistem Jimpitan';

echo "=== AUTO SEND ULTAH & MOTIVASI (MULTI-DESA) ===\n";
echo "Waktu eksekusi : " . date('Y-m-d H:i:s') . " WIB\n";
echo "Desa WA utama  : {$primaryWaVillageId} (WA " . ($isWaEnabled ? 'AKTIF' : 'NONAKTIF') . ")\n\n";

$villages = getActiveVillages($pdo, 'ultah');
echo "Desa aktif terdeteksi: " . count($villages) . " desa\n";

$sentCount    = 0;
$skippedCount = 0;

foreach ($villages as $village) {
    $vId   = $village['id'];
    $vName = $village['name'];

    echo "\n--------------------------------------------------\n";
    echo "🏡 Memproses Desa: {$vName} (ID: {$vId})\n";

    // Anti-duplikasi harian khusus untuk room desa ini
    if (hasReportSentToday($pdo, $vId, ['SELAMAT ULANG TAHUN', 'MOTIVASI HARI INI'])) {
        echo "⏭️  [{$vId}] Dilewati: Pesan ultah/motivasi hari ini sudah pernah dikirim ke GROUP_{$vId}.\n";
        $skippedCount++;
        continue;
    }

    // Bangun pesan ultah (atau motivasi harian dengan nama desa dinamis) khusus desa $vId
    $result = buildUcapanUltah($pdo, $vId, $vName, true);
    if (!empty($result['error']) || empty($result['message'])) {
        echo "❌ [{$vId}] Gagal membangun pesan ultah/motivasi.\n";
        $skippedCount++;
        continue;
    }

    $jenis   = !empty($result['hasBirthday']) ? "Ucapan Ultah ({$result['count']} warga)" : "Motivasi Harian";
    $message = $result['message'];
    echo "ℹ️  [{$vId}] Jenis pesan: {$jenis}\n";

    // 1. Kirim ke Chat Grup Aplikasi desa masing-masing (GROUP_<vId> + FCM)
    $okChat   = sendToGroupChat($pdo, $message, $senderName, $vId);
    $chatRes  = getLastChatSendResult();
    $fcmStats = $chatRes['fcm'] ?? ['total' => 0, 'success' => 0, 'cleaned' => 0];
    if ($okChat) {
        $sentCount++;
    }

    // 2. Kirim ke WhatsApp Group HANYA untuk desa utama Anda sendiri
    $waStatus = 'tidak_digunakan';
    $waRes    = null;
    if ($isWaEnabled && $primaryWaVillageId !== '' && $vId === $primaryWaVillageId) {
        echo "--- Mengirim via WhatsApp Group (Khusus Desa Utama: {$vId}) ---\n";
        $okWa     = sendToWhatsAppGroup($waConfig, $message);
        $waStatus = $okWa ? 'terkirim' : 'gagal';
        $waRes    = getLastWaSendResult();
    }

    // 3. Catat ke activity_logs (1 baris ringkas per desa)
    $waLabel    = formatWaLogSuffix($waStatus, $waRes);
    $logDetails = [
        'reportType'    => !empty($result['hasBirthday']) ? 'ultah' : 'motivasi',
        'hasBirthday'   => !empty($result['hasBirthday']),
        'birthdayCount' => (int)($result['count'] ?? 0),
        'roomId'        => 'GROUP_' . $vId,
        'msgId'         => $chatRes['msgId'] ?? null,
        'chatOk'        => $okChat,
        'fcmSuccess'    => $fcmStats['success'],
        'fcmTotal'      => $fcmStats['total'],
        'fcmCleaned'    => $fcmStats['cleaned'],
        'waStatus'      => $waStatus,
    ];
    if ($waRes !== null) {
        $logDetails['waHttpCode']  = $waRes['httpCode'] ?? 0;
        $logDetails['waSessionId'] = $waRes['sessionId'] ?? '';
        $logDetails['waTarget']    = $waRes['target'] ?? '';
        $logDetails['waAttempts']  = $waRes['attempts'] ?? 1;
        if (!empty($waRes['error'])) {
            $logDetails['waError'] = $waRes['error'];
        }
        if (!empty($waRes['response']) && $waStatus === 'gagal') {
            $logDetails['waResponse'] = $waRes['response'];
        }
    }
    logNotificationActivity($pdo, [
        'villageId'   => $vId,
        'action'      => 'AUTO_NOTIFY_ULTAH',
        'targetId'    => 'GROUP_' . $vId,
        'targetName'  => $vName,
        'description' => "{$jenis} " . ($okChat ? 'terkirim' : 'gagal') . " ke GROUP_{$vId} (FCM: {$fcmStats['success']}/{$fcmStats['total']} perangkat{$waLabel})",
        'details'     => $logDetails,
    ]);
}

echo "\n==================================================\n";
echo "Selesai! Terkirim: {$sentCount} desa | Dilewati: {$skippedCount} desa\n";
