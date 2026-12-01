<?php
// Skrip uji kirim pesan (khusus desa utama WA)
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
require_once __DIR__ . '/ambil_data_jaga.php';
require_once __DIR__ . '/ambil_data_jimpitan.php';
require_once __DIR__ . '/ambil_data_tagihan.php';

$waConfig  = get_wa_group_settings();
$villageId = isset($_GET['villageId']) && trim((string)$_GET['villageId']) !== ''
    ? trim((string)$_GET['villageId'])
    : $waConfig['villageId'];

// Pilih jenis test: ?type=ultah | jaga | jimpitan | tagihan (default: ultah)
$type = isset($_GET['type']) ? strtolower(trim((string)$_GET['type'])) : 'ultah';

switch ($type) {
    case 'jaga':
        $res = buildJadwalJaga($pdo, $villageId, null);
        break;
    case 'jimpitan':
        $res = buildLaporanJimpitan($pdo, $villageId, null, null);
        break;
    case 'tagihan':
        $res = buildLaporanTagihan($pdo, $villageId, null, null);
        break;
    case 'ultah':
    default:
        $res = buildUcapanUltah($pdo, $villageId, null, true);
        break;
}

$message = trim((string)($res['message'] ?? ''));
if ($message === '') {
    $message = 'Test pesan - ' . date('Y-m-d H:i:s');
}

echo "=== TEST PESAN ({$type}) UNTUK DESA {$villageId} ===\n\n";
echo $message . "\n\n";

echo "--- Mengirim via Appsbee WA ---\n";
sendToWhatsAppGroup($waConfig, $message);
$waDiag = getLastWaSendResult();
if ($waDiag !== null) {
    echo "\nDetail WA:\n" . json_encode($waDiag, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE) . "\n";
}
