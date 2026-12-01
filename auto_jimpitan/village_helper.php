<?php
/**
 * Helper Multi-Desa untuk Auto Jimpitan
 *
 * - Mengambil daftar desa yang benar-benar aktif (tidak suspended/canceled,
 *   punya warga aktif, dan menunjukkan aktivitas nyata di aplikasi).
 * - Menyediakan guard anti-duplikasi harian agar cron tidak mengirim ganda.
 * - Menyediakan helper kirim WhatsApp khusus untuk desa utama saja.
 */
date_default_timezone_set('Asia/Jakarta');

if (!function_exists('escapeMarkdown')) {
    function escapeMarkdown($text) {
        return trim((string)$text);
    }
}

/**
 * Mengambil daftar desa yang benar-benar aktif.
 *
 * Kriteria desa aktif:
 * 1. Terdaftar di tabel `villages` dengan id valid (bukan kosong / 'ALL').
 * 2. Langganan terakhir di `village_subscriptions` TIDAK berstatus SUSPENDED / CANCELED
 *    (status ACTIVE atau GRACE_PERIOD, atau belum punya baris langganan / desa lama).
 * 3. Memiliki minimal 1 warga aktif (`status = ACTIVE` & `statusHidup` aktif) dan
 *    menunjukkan aktivitas nyata dalam 7 hari terakhir (`lastSeen` warga aktif
 *    dalam 7 hari terakhir ATAU riwayat scan `jimpitan_history` dalam 7 hari terakhir).
 * 4. Tidak mematikan notifikasi tipe laporan tersebut di `villages.config`
 *    (opsional: `config.autoNotifications.<reportType> === false`).
 *
 * @param PDO    $pdo
 * @param string $reportType  'jimpitan' | 'jaga' | 'ultah' | 'tagihan' | ''
 * @return array<int, array{id: string, name: string, config: array}>
 */
function getActiveVillages(PDO $pdo, string $reportType = ''): array {
    $sql = "
        SELECT v.id, v.name, v.config
        FROM villages v
        LEFT JOIN (
            SELECT vs1.villageId, vs1.status
            FROM village_subscriptions vs1
            INNER JOIN (
                SELECT villageId, MAX(id) AS max_id
                FROM village_subscriptions
                GROUP BY villageId
            ) latest ON latest.villageId = vs1.villageId AND latest.max_id = vs1.id
        ) sub ON sub.villageId = v.id
        WHERE v.id IS NOT NULL
          AND TRIM(v.id) != ''
          AND UPPER(TRIM(v.id)) != 'ALL'
          AND (
              sub.status IS NULL
              OR UPPER(sub.status) IN ('ACTIVE', 'GRACE_PERIOD')
          )
          AND EXISTS (
              SELECT 1
              FROM users u
              WHERE u.villageId = v.id
                AND (u.status IS NULL OR TRIM(u.status) = '' OR UPPER(TRIM(u.status)) = 'ACTIVE')
                AND (
                    u.statusHidup IS NULL
                    OR TRIM(u.statusHidup) = ''
                    OR LOWER(TRIM(u.statusHidup)) IN ('aktif', 'hidup')
                )
          )
          AND (
              EXISTS (
                  SELECT 1
                  FROM users u2
                  WHERE u2.villageId = v.id
                    AND (u2.status IS NULL OR TRIM(u2.status) = '' OR UPPER(TRIM(u2.status)) = 'ACTIVE')
                    AND (
                        u2.statusHidup IS NULL
                        OR TRIM(u2.statusHidup) = ''
                        OR LOWER(TRIM(u2.statusHidup)) IN ('aktif', 'hidup')
                    )
                    AND u2.lastSeen IS NOT NULL
                    AND u2.lastSeen >= DATE_SUB(NOW(), INTERVAL 7 DAY)
              )
              OR EXISTS (
                  SELECT 1
                  FROM jimpitan_history jh
                  WHERE jh.villageId = v.id
                    AND jh.date >= DATE_SUB(CURDATE(), INTERVAL 7 DAY)
              )
          )
        ORDER BY v.id ASC
    ";

    $stmt = $pdo->prepare($sql);
    $stmt->execute();
    $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

    $activeVillages = [];
    foreach ($rows as $row) {
        $vId = trim((string)($row['id'] ?? ''));
        if ($vId === '' || strtoupper($vId) === 'ALL') {
            continue;
        }

        $config = [];
        if (!empty($row['config'])) {
            $decoded = is_string($row['config']) ? json_decode($row['config'], true) : $row['config'];
            if (is_array($decoded)) {
                $config = $decoded;
            }
        }

        // Hormati pengaturan opt-out per desa jika ada di villages.config
        if ($reportType !== '' && isset($config['autoNotifications']) && is_array($config['autoNotifications'])) {
            if (array_key_exists($reportType, $config['autoNotifications']) && $config['autoNotifications'][$reportType] === false) {
                echo "ℹ️  [{$vId}] Dilewati: Notifikasi otomatis '{$reportType}' dinonaktifkan di config desa.\n";
                continue;
            }
        }

        $activeVillages[] = [
            'id'     => $vId,
            'name'   => trim((string)($row['name'] ?? $vId)),
            'config' => $config,
        ];
    }

    return $activeVillages;
}

/**
 * Mengecek apakah laporan jenis tertentu sudah pernah dikirim oleh SYSTEM
 * ke grup desa tersebut pada hari ini (mencegah duplikasi jika cron jalan 2x).
 *
 * @param PDO         $pdo
 * @param string      $villageId
 * @param array       $markers   Daftar substring penanda header pesan (OR)
 * @param string|null $todayYmd  Default: hari ini (Asia/Jakarta)
 * @return bool
 */
function hasReportSentToday(PDO $pdo, string $villageId, array $markers, ?string $todayYmd = null): bool {
    if ($villageId === '' || empty($markers)) {
        return false;
    }

    $today = $todayYmd ?: date('Y-m-d');
    $startOfDay = $today . ' 00:00:00';
    $endOfDay   = $today . ' 23:59:59';
    $roomId     = 'GROUP_' . $villageId;

    $likeClauses = [];
    $params = [
        ':villageId'  => $villageId,
        ':roomId'     => $roomId,
        ':startOfDay' => $startOfDay,
        ':endOfDay'   => $endOfDay,
    ];

    foreach (array_values($markers) as $idx => $marker) {
        $paramName = ':m' . $idx;
        $likeClauses[] = "message LIKE {$paramName}";
        $params[$paramName] = '%' . $marker . '%';
    }

    $sql = "
        SELECT 1
        FROM chat_messages
        WHERE senderUid = 'SYSTEM'
          AND villageId = :villageId
          AND roomId = :roomId
          AND isDeleted = 0
          AND createdAt BETWEEN :startOfDay AND :endOfDay
          AND (" . implode(' OR ', $likeClauses) . ")
        LIMIT 1
    ";

    try {
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        return (bool)$stmt->fetchColumn();
    } catch (Throwable $e) {
        error_log("Gagal cek duplikasi harian untuk {$villageId}: " . $e->getMessage());
        return false;
    }
}

$GLOBALS['__last_wa_send_result'] = null;

/**
 * Mengambil detail hasil pengiriman WhatsApp terakhir (untuk diagnostik & activity_logs).
 *
 * @return array|null
 */
function getLastWaSendResult(): ?array {
    return $GLOBALS['__last_wa_send_result'] ?? null;
}

/**
 * Format label ringkas status WA untuk kolom description di activity_logs.
 */
function formatWaLogSuffix(string $waStatus, ?array $waRes = null): string {
    if ($waStatus === 'tidak_digunakan') {
        return '';
    }
    if ($waStatus === 'gagal' && !empty($waRes['error'])) {
        $shortErr = mb_substr((string)$waRes['error'], 0, 120);
        return ", WA: Gagal ({$shortErr})";
    }
    return ', WA: ' . ucfirst($waStatus);
}

/**
 * Mengirim pesan ke WhatsApp Group (khusus desa utama yang dikonfigurasi di system_settings).
 * Mendukung 1x retry otomatis jika terjadi gangguan koneksi / HTTP 5xx, serta mencatat detail
 * HTTP code, cURL error, dan response body ke getLastWaSendResult().
 *
 * @param array  $waConfig Hasil get_wa_group_settings()
 * @param string $message
 * @return bool
 */
function sendToWhatsAppGroup(array $waConfig, string $message): bool {
    $GLOBALS['__last_wa_send_result'] = null;

    if (empty($waConfig['isEnabled'])) {
        echo "ℹ️  WhatsApp dilewati (Dinonaktifkan di Pengaturan Sistem).\n";
        $GLOBALS['__last_wa_send_result'] = [
            'ok'        => false,
            'httpCode'  => 0,
            'curlError' => '',
            'response'  => '',
            'error'     => 'Dinonaktifkan di Pengaturan Sistem',
            'attempts'  => 0,
        ];
        return false;
    }

    $targetNumber  = trim((string)($waConfig['targetNumber'] ?? ''));
    $appsbeeUrl    = trim((string)($waConfig['appsbeeUrl'] ?? ''));
    $appsbeeApiKey = trim((string)($waConfig['appsbeeApiKey'] ?? ''));
    $sessionId     = trim((string)($waConfig['sessionId'] ?? 'appsbee'));

    if ($targetNumber === '' || $appsbeeUrl === '') {
        echo "⚠️  WhatsApp dilewati (Target/URL belum dikonfigurasi).\n";
        $GLOBALS['__last_wa_send_result'] = [
            'ok'        => false,
            'httpCode'  => 0,
            'curlError' => '',
            'response'  => '',
            'error'     => 'Target/URL WA belum dikonfigurasi',
            'sessionId' => $sessionId,
            'target'    => $targetNumber,
            'url'       => $appsbeeUrl,
            'attempts'  => 0,
        ];
        return false;
    }

    $appsbeeData = [
        'sessionId' => $sessionId,
        'number'    => $targetNumber,
        'message'   => $message,
    ];
    $payloadJson = json_encode($appsbeeData, JSON_UNESCAPED_UNICODE);

    $maxAttempts = 2;
    $httpCode    = 0;
    $curlErr     = '';
    $result      = '';
    $attempt     = 0;

    for ($attempt = 1; $attempt <= $maxAttempts; $attempt++) {
        $ch = curl_init($appsbeeUrl);
        curl_setopt($ch, CURLOPT_POST, true);
        curl_setopt($ch, CURLOPT_POSTFIELDS, $payloadJson);
        curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
        curl_setopt($ch, CURLOPT_HTTPHEADER, [
            'Content-Type: application/json',
            'x-api-key: ' . $appsbeeApiKey,
        ]);
        curl_setopt($ch, CURLOPT_TIMEOUT, 30);
        curl_setopt($ch, CURLOPT_CONNECTTIMEOUT, 10);
        curl_setopt($ch, CURLOPT_SSL_VERIFYPEER, false);

        $raw      = curl_exec($ch);
        $curlErr  = curl_error($ch);
        $httpCode = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);

        $result = is_string($raw) ? trim($raw) : '';

        $decoded   = json_decode($result, true);
        $apiFailed = is_array($decoded) && (
            (array_key_exists('success', $decoded) && $decoded['success'] === false) ||
            (array_key_exists('status', $decoded) && $decoded['status'] === false)
        );

        if ($httpCode >= 200 && $httpCode < 300 && !$apiFailed) {
            echo "✅ Appsbee WA: Berhasil dikirim ke {$targetNumber} (HTTP {$httpCode}, percobaan #{$attempt})!\n";
            $GLOBALS['__last_wa_send_result'] = [
                'ok'        => true,
                'httpCode'  => $httpCode,
                'curlError' => '',
                'response'  => mb_substr($result, 0, 300),
                'error'     => null,
                'sessionId' => $sessionId,
                'target'    => $targetNumber,
                'url'       => $appsbeeUrl,
                'attempts'  => $attempt,
            ];
            return true;
        }

        // Retry 1x hanya untuk error sementara (koneksi/timeout atau HTTP 5xx)
        if ($attempt < $maxAttempts && ($httpCode === 0 || $httpCode >= 500)) {
            echo "⚠️  Appsbee WA percobaan #{$attempt} gagal (HTTP {$httpCode}" . ($curlErr ? ", cURL: {$curlErr}" : '') . "), mencoba ulang 2 detik lagi...\n";
            sleep(2);
            continue;
        }
        break;
    }

    $decodedErr = json_decode($result, true);
    $apiMsg = '';
    if (is_array($decodedErr)) {
        $apiMsg = (string)($decodedErr['error'] ?? $decodedErr['message'] ?? $decodedErr['reason'] ?? '');
    }
    if ($httpCode === 0) {
        $reason = 'Koneksi/Timeout: ' . ($curlErr !== '' ? $curlErr : 'Tidak ada respon dari server WA');
    } elseif ($apiMsg !== '') {
        $reason = "HTTP {$httpCode}: {$apiMsg}";
    } elseif ($result !== '') {
        $reason = "HTTP {$httpCode}: " . mb_substr(strip_tags($result), 0, 150);
    } else {
        $reason = "HTTP {$httpCode}";
    }

    echo "❌ Appsbee WA: Gagal ({$reason}) - Response: {$result}\n";
    $GLOBALS['__last_wa_send_result'] = [
        'ok'        => false,
        'httpCode'  => $httpCode,
        'curlError' => $curlErr,
        'response'  => mb_substr($result, 0, 300),
        'error'     => $reason,
        'sessionId' => $sessionId,
        'target'    => $targetNumber,
        'url'       => $appsbeeUrl,
        'attempts'  => $attempt,
    ];
    return false;
}

/**
 * Mencatat ringkasan aktivitas notifikasi otomatis ke tabel `activity_logs`
 * (1 baris ringkas per desa per laporan terkirim, aman & tidak pernah mengganggu cron).
 *
 * @param PDO   $pdo
 * @param array $params  Keys: villageId, action, targetId, targetName, description, details
 * @return void
 */
function logNotificationActivity(PDO $pdo, array $params): void {
    try {
        $actId = 'act_' . sprintf(
            '%04x%04x-%04x-%04x-%04x-%04x%04x%04x',
            mt_rand(0, 0xffff), mt_rand(0, 0xffff),
            mt_rand(0, 0xffff),
            mt_rand(0, 0x0fff) | 0x4000,
            mt_rand(0, 0x3fff) | 0x8000,
            mt_rand(0, 0xffff), mt_rand(0, 0xffff), mt_rand(0, 0xffff)
        );

        $now     = date('Y-m-d H:i:s');
        $details = isset($params['details'])
            ? json_encode($params['details'], JSON_UNESCAPED_UNICODE)
            : null;

        $stmt = $pdo->prepare("
            INSERT INTO activity_logs
                (id, villageId, userId, userName, userEmail, userRole, action, targetId, targetName, description, details, ip, userAgent, createdAt, updatedAt)
            VALUES
                (:id, :villageId, :userId, :userName, NULL, :userRole, :action, :targetId, :targetName, :description, :details, :ip, :userAgent, :createdAt, :updatedAt)
        ");

        $stmt->execute([
            ':id'          => $actId,
            ':villageId'   => $params['villageId'] ?? null,
            ':userId'      => 'SYSTEM',
            ':userName'    => 'Sistem Otomatis (Cron)',
            ':userRole'    => 'SYSTEM',
            ':action'      => strtoupper((string)($params['action'] ?? 'AUTO_NOTIFY')),
            ':targetId'    => $params['targetId'] ?? null,
            ':targetName'  => $params['targetName'] ?? null,
            ':description' => (string)($params['description'] ?? ''),
            ':details'     => $details,
            ':ip'          => '127.0.0.1',
            ':userAgent'   => 'Cron-AutoJimpitan/PHP',
            ':createdAt'   => $now,
            ':updatedAt'   => $now,
        ]);
    } catch (Throwable $e) {
        error_log("Gagal mencatat activity_logs notifikasi: " . $e->getMessage());
    }
}
