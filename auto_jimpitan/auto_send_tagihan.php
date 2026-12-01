<?php
/**
 * Cron Multi-Desa: Rekapitulasi Tagihan Jimpitan Bulanan (Bulan Kemarin)
 *
 * - Mengirim ke Chat Grup Aplikasi (chat_messages + FCM) untuk SEMUA desa yang benar-benar aktif,
 *   memiliki tarif jimpitan harian aktif, dan memiliki transaksi jimpitan pada bulan kemarin (smart skip).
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
require_once __DIR__ . '/ambil_data_tagihan.php';

$waConfig           = get_wa_group_settings();
$primaryWaVillageId = trim((string)($waConfig['villageId'] ?? ''));
$isWaEnabled        = !empty($waConfig['isEnabled']);
$senderName         = 'Sistem Jimpitan';
$targetMonth        = (isset($_GET['month']) && preg_match('/^\d{4}-\d{2}$/', (string)$_GET['month']))
    ? (string)$_GET['month']
    : null;

echo "=== AUTO SEND TAGIHAN JIMPITAN BULANAN (MULTI-DESA) ===\n";
echo "Waktu eksekusi : " . date('Y-m-d H:i:s') . " WIB\n";
echo "Desa WA utama  : {$primaryWaVillageId} (WA " . ($isWaEnabled ? 'AKTIF' : 'NONAKTIF') . ")\n\n";

$villages = getActiveVillages($pdo, 'tagihan');
echo "Desa aktif terdeteksi: " . count($villages) . " desa\n";

$sentCount    = 0;
$skippedCount = 0;

foreach ($villages as $village) {
    $vId   = $village['id'];
    $vName = $village['name'];

    echo "\n--------------------------------------------------\n";
    echo "🏡 Memproses Desa: {$vName} (ID: {$vId})\n";

    // Anti-duplikasi harian khusus untuk room desa ini
    if (hasReportSentToday($pdo, $vId, ['INFORMASI TAGIHAN JIMPITAN'])) {
        echo "⏭️  [{$vId}] Dilewati: Informasi tagihan hari ini sudah pernah dikirim ke GROUP_{$vId}.\n";
        $skippedCount++;
        continue;
    }

    // Bangun pesan rekap tagihan terisolasi khusus desa $vId (hanya KK aktif)
    $result = buildLaporanTagihan($pdo, $vId, $vName, $targetMonth);
    if (!empty($result['error']) || empty($result['message'])) {
        echo "❌ [{$vId}] Gagal membangun pesan tagihan.\n";
        $skippedCount++;
        continue;
    }

    // Smart skip: lewati desa yang belum punya tarif jimpitan harian atau tidak ada aktivitas bulan kemarin
    if (empty($result['hasActivity'])) {
        echo "⏭️  [{$vId}] Dilewati: Tidak ada tarif jimpitan aktif / tidak ada aktivitas jimpitan bulan kemarin.\n";
        $skippedCount++;
        continue;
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
    if ($isWaEnabled && $primaryWaVillageId !== '' && $vId === $primaryWaVillageId) {
        echo "--- Mengirim via WhatsApp Group (Khusus Desa Utama: {$vId}) ---\n";
        $okWa     = sendToWhatsAppGroup($waConfig, $message);
        $waStatus = $okWa ? 'terkirim' : 'gagal';
        $waRes    = getLastWaSendResult();
    }

    // 3. Catat ke activity_logs (1 baris ringkas per desa)
    $totalKk    = (int)($result['totalKk'] ?? 0);
    $waLabel    = formatWaLogSuffix($waStatus, $waRes);
    $logDetails = [
        'reportType'  => 'tagihan',
        'targetMonth' => $targetMonth ?: (new DateTime('first day of last month'))->format('Y-m'),
        'totalKk'     => $totalKk,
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
        'action'      => 'AUTO_NOTIFY_TAGIHAN',
        'targetId'    => 'GROUP_' . $vId,
        'targetName'  => $vName,
        'description' => "Tagihan Jimpitan Bulanan ({$totalKk} KK) " . ($okChat ? 'terkirim' : 'gagal') . " ke GROUP_{$vId} (FCM: {$fcmStats['success']}/{$fcmStats['total']} perangkat{$waLabel})",
        'details'     => $logDetails,
    ]);
}

echo "\n==================================================\n";
echo "Selesai! Terkirim: {$sentCount} desa | Dilewati: {$skippedCount} desa\n";
