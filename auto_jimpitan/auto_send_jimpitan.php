<?php
/**
 * Cron Multi-Desa: Laporan Jimpitan Semalam
 *
 * - Mengirim ke Chat Grup Aplikasi (chat_messages + FCM) untuk SEMUA desa yang benar-benar aktif
 *   dan memiliki aktivitas jimpitan pada tanggal target (smart skip agar tidak spam Rp 0).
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
require_once __DIR__ . '/ambil_data_jimpitan.php';

$waConfig           = get_wa_group_settings();
$primaryWaVillageId = trim((string)($waConfig['villageId'] ?? ''));
$isWaEnabled        = !empty($waConfig['isEnabled']);
$senderName         = 'Sistem Jimpitan';
$targetDate         = (isset($_GET['date']) && preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)$_GET['date']))
    ? (string)$_GET['date']
    : (new DateTime('yesterday'))->format('Y-m-d');

echo "=== AUTO SEND LAPORAN JIMPITAN (MULTI-DESA) ===\n";
echo "Tanggal laporan : {$targetDate} (dijalankan " . date('Y-m-d H:i:s') . " WIB)\n";
echo "Desa WA utama   : {$primaryWaVillageId} (WA " . ($isWaEnabled ? 'AKTIF' : 'NONAKTIF') . ")\n\n";

$villages = getActiveVillages($pdo, 'jimpitan');
echo "Desa aktif terdeteksi: " . count($villages) . " desa\n";

$sentCount    = 0;
$skippedCount = 0;

foreach ($villages as $village) {
    $vId   = $village['id'];
    $vName = $village['name'];

    echo "\n--------------------------------------------------\n";
    echo "🏡 Memproses Desa: {$vName} (ID: {$vId})\n";

    // Anti-duplikasi harian khusus untuk room desa ini
    if (hasReportSentToday($pdo, $vId, ['LAPORAN JIMPITAN'])) {
        echo "⏭️  [{$vId}] Dilewati: Laporan jimpitan hari ini sudah pernah dikirim ke GROUP_{$vId}.\n";
        $skippedCount++;
        continue;
    }

    // Bangun laporan terisolasi khusus desa $vId
    $result = buildLaporanJimpitan($pdo, $vId, $vName, $targetDate);
    if (!empty($result['error']) || empty($result['message'])) {
        echo "❌ [{$vId}] Gagal membangun pesan laporan jimpitan.\n";
        $skippedCount++;
        continue;
    }

    // Smart skip: hanya lewati desa yang sama sekali tidak memakai jimpitan (0 scan dalam 7 hari terakhir)
    // Jika desa rutin jimpitan (atau desa utama), TETAP kirim meski semalam tidak ada scan (misal hujan/berhalangan)
    $isPrimaryVillage = ($primaryWaVillageId !== '' && $vId === $primaryWaVillageId);
    if (empty($result['hasRecentJimpitan']) && !$isPrimaryVillage) {
        echo "⏭️  [{$vId}] Dilewati: Desa belum/tidak menjalankan fitur jimpitan dalam 7 hari terakhir.\n";
        $skippedCount++;
        continue;
    }

    if (empty($result['hasActivity'])) {
        echo "ℹ️  [{$vId}] Tidak ada scan semalam (tetap mengirim laporan informasi kosong/hujan).\n";
    }

    $message = $result['message'];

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
    if ($isWaEnabled && $isPrimaryVillage) {
        echo "--- Mengirim via WhatsApp Group (Khusus Desa Utama: {$vId}) ---\n";
        $okWa     = sendToWhatsAppGroup($waConfig, $message);
        $waStatus = $okWa ? 'terkirim' : 'gagal';
        $waRes    = getLastWaSendResult();
    }

    // 3. Catat ke activity_logs (1 baris ringkas per desa)
    $ketAktivitas = !empty($result['hasActivity']) ? "tgl {$targetDate}" : "tgl {$targetDate}, tanpa scan/hujan";
    $waLabel      = formatWaLogSuffix($waStatus, $waRes);
    $logDetails   = [
        'reportType'  => 'jimpitan',
        'targetDate'  => $targetDate,
        'hasActivity' => !empty($result['hasActivity']),
        'roomId'      => 'GROUP_' . $vId,
        'msgId'       => $chatRes['msgId'] ?? null,
        'chatOk'      => $okChat,
        'fcmSuccess'  => $fcmStats['success'],
        'fcmTotal'    => $fcmStats['total'],
        'fcmCleaned'  => $fcmStats['cleaned'],
        'waStatus'    => $waStatus,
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
        'action'      => 'AUTO_NOTIFY_JIMPITAN',
        'targetId'    => 'GROUP_' . $vId,
        'targetName'  => $vName,
        'description' => "Laporan Jimpitan ({$ketAktivitas}) " . ($okChat ? 'terkirim' : 'gagal') . " ke GROUP_{$vId} (FCM: {$fcmStats['success']}/{$fcmStats['total']} perangkat{$waLabel})",
        'details'     => $logDetails,
    ]);
}

echo "\n==================================================\n";
echo "Selesai! Terkirim: {$sentCount} desa | Dilewati: {$skippedCount} desa\n";
