<?php
/**
 * Helper: Kirim pesan ke chat_messages dan trigger notifikasi FCM
 *
 * Menyimpan pesan ke tabel chat_messages di database appsbeem_jimpitan_admin
 * dengan roomId GROUP_<villageId> agar masuk tepat ke Group Warga desa masing-masing.
 *
 * KEAMANAN MULTI-DESA:
 * - Tidak pernah fallback otomatis ke 'village_001' jika $villageId kosong.
 * - Memvalidasi keberadaan desa di tabel `villages` sebelum menyimpan pesan.
 *
 * @param PDO    $pdo        Koneksi PDO (dari db.php)
 * @param string $message    Isi pesan yang akan dikirim
 * @param string $senderName Nama pengirim (default: Sistem Jimpitan)
 * @param string $villageId  ID desa target (WAJIB diisi)
 * @return bool
 */
date_default_timezone_set('Asia/Jakarta');

function getLastChatSendResult(): array {
    return $GLOBALS['_last_chat_send_result'] ?? [
        'ok'     => false,
        'msgId'  => null,
        'roomId' => null,
        'fcm'    => ['total' => 0, 'success' => 0, 'cleaned' => 0],
    ];
}

function sendToGroupChat($pdo, $message, $senderName = 'Sistem Jimpitan', $villageId = '') {
    $GLOBALS['_last_chat_send_result'] = [
        'ok'     => false,
        'msgId'  => null,
        'roomId' => null,
        'fcm'    => ['total' => 0, 'success' => 0, 'cleaned' => 0],
    ];

    $villageId = trim((string)$villageId);
    $message   = trim((string)$message);
    $senderName = trim((string)$senderName) !== '' ? trim((string)$senderName) : 'Sistem Jimpitan';

    // Guard ketat: jangan pernah kirim jika villageId tidak valid (mencegah salah grup desa)
    if ($villageId === '' || strtoupper($villageId) === 'ALL') {
        echo "❌ Chat Group Error: villageId tidak valid ('{$villageId}'). Pengiriman dibatalkan demi keamanan.\n";
        return false;
    }
    if ($message === '') {
        echo "⚠️  Chat Group [{$villageId}]: Pesan kosong, dilewati.\n";
        return false;
    }

    // Validasi bahwa villageId benar-benar terdaftar di tabel villages
    static $verifiedVillages = [];
    if (!isset($verifiedVillages[$villageId])) {
        try {
            $stmtCheck = $pdo->prepare("SELECT id FROM villages WHERE id = :villageId LIMIT 1");
            $stmtCheck->execute([':villageId' => $villageId]);
            $verifiedVillages[$villageId] = (bool)$stmtCheck->fetchColumn();
        } catch (Throwable $e) {
            echo "❌ Chat Group Error [{$villageId}]: Gagal memverifikasi desa: " . $e->getMessage() . "\n";
            return false;
        }
    }

    if (!$verifiedVillages[$villageId]) {
        echo "❌ Chat Group Error: Desa '{$villageId}' tidak ditemukan di tabel villages. Dibatalkan.\n";
        return false;
    }

    $roomId = 'GROUP_' . $villageId;

    try {
        $msgId = 'msg_' . str_replace('-', '', sprintf(
            '%04x%04x-%04x-%04x-%04x-%04x%04x%04x',
            mt_rand(0, 0xffff), mt_rand(0, 0xffff),
            mt_rand(0, 0xffff),
            mt_rand(0, 0x0fff) | 0x4000,
            mt_rand(0, 0x3fff) | 0x8000,
            mt_rand(0, 0xffff), mt_rand(0, 0xffff), mt_rand(0, 0xffff)
        ));

        $now = date('Y-m-d H:i:s');

        $stmt = $pdo->prepare("
            INSERT INTO chat_messages
                (id, senderUid, receiverUid, message, isRead, villageId, createdAt, updatedAt, roomId, senderName, isDeleted, isEdited)
            VALUES
                (:id, 'SYSTEM', NULL, :message, 0, :villageId, :createdAt, :updatedAt, :roomId, :senderName, 0, 0)
        ");

        $stmt->execute([
            ':id'         => $msgId,
            ':message'    => $message,
            ':villageId'  => $villageId,
            ':createdAt'  => $now,
            ':updatedAt'  => $now,
            ':roomId'     => $roomId,
            ':senderName' => $senderName,
        ]);

        echo "✅ Chat Group [{$villageId}]: Pesan tersimpan ke chat_messages (ID: {$msgId}, Room: {$roomId})\n";

    } catch (Exception $e) {
        echo "❌ Chat Group Error [{$villageId}]: " . $e->getMessage() . "\n";
        return false;
    }

    // Trigger push notification FCM dipisahkan dalam try-catch agar insert DB tetap sukses
    $fcmStats = ['total' => 0, 'success' => 0, 'cleaned' => 0];
    try {
        require_once __DIR__ . '/fcm_helper.php';
        sendFCMNotificationNew($pdo, $message, $senderName, $villageId, $roomId);
        if (function_exists('getLastFCMStats')) {
            $fcmStats = getLastFCMStats();
        }
    } catch (Throwable $e) {
        echo "⚠️  FCM Error [{$villageId}]: " . $e->getMessage() . "\n";
    }

    $GLOBALS['_last_chat_send_result'] = [
        'ok'     => true,
        'msgId'  => $msgId,
        'roomId' => $roomId,
        'fcm'    => $fcmStats,
    ];

    return true;
}
