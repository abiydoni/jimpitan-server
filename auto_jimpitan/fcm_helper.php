<?php
/**
 * Helper FCM HTTP v1 (Multi-Desa & Efisien)
 *
 * Optimasi:
 * 1. Cache OAuth2 Access Token & project_id di memori (cukup 1x request Google untuk semua desa).
 * 2. Pengiriman paralel menggunakan curl_multi (batch 25 perangkat sekaligus).
 * 3. Auto-cleanup token FCM yang sudah UNREGISTERED / invalid di database agar tidak membebani cron berikutnya.
 * 4. Isolasi ketat per villageId dan hanya kirim ke warga aktif (status & statusHidup aktif).
 */

function loadFCMServiceAccountConfig() {
    static $cachedConfig = null;
    if ($cachedConfig !== null) {
        return $cachedConfig;
    }

    $jsonFile = __DIR__ . '/serviceAccountKey.json';
    if (!file_exists($jsonFile)) {
        $jsonFile = __DIR__ . '/../serviceAccountKey.json';
    }
    if (!file_exists($jsonFile)) {
        return null;
    }

    $jsonContent = file_get_contents($jsonFile);
    $config = json_decode($jsonContent, true);
    if (!is_array($config)) {
        return null;
    }

    $cachedConfig = $config;
    return $cachedConfig;
}

function getFCMAccessTokenNew() {
    static $cachedToken = null;
    static $cachedExpiresAt = 0;

    // Gunakan token dari cache memori selama masih berlaku (> 5 menit sebelum expired)
    if ($cachedToken !== null && time() < ($cachedExpiresAt - 300)) {
        return $cachedToken;
    }

    $config = loadFCMServiceAccountConfig();
    if (!$config) {
        return null;
    }

    $clientEmail = $config['client_email'] ?? null;
    $privateKey  = $config['private_key'] ?? null;
    $tokenUri    = $config['token_uri'] ?? 'https://oauth2.googleapis.com/token';

    if (!$clientEmail || !$privateKey) {
        return null;
    }

    $header = json_encode(['alg' => 'RS256', 'typ' => 'JWT']);

    // Sinkronkan waktu dengan header Date dari Google (1x per refresh token)
    $chTime = curl_init('https://oauth2.googleapis.com/token');
    curl_setopt($chTime, CURLOPT_NOBODY, true);
    curl_setopt($chTime, CURLOPT_RETURNTRANSFER, true);
    curl_setopt($chTime, CURLOPT_HEADER, true);
    curl_setopt($chTime, CURLOPT_SSL_VERIFYPEER, false);
    curl_setopt($chTime, CURLOPT_TIMEOUT, 10);
    curl_setopt($chTime, CURLOPT_CONNECTTIMEOUT, 5);
    $responseHeader = curl_exec($chTime);
    curl_close($chTime);

    $now = time();
    if (is_string($responseHeader) && preg_match('/^Date:\s+(.*)$/mi', $responseHeader, $matches)) {
        $parsed = strtotime(trim($matches[1]));
        if ($parsed !== false) {
            $now = $parsed;
        }
    }

    $payload = json_encode([
        'iss'   => $clientEmail,
        'scope' => 'https://www.googleapis.com/auth/cloud-platform https://www.googleapis.com/auth/firebase.messaging',
        'aud'   => $tokenUri,
        'exp'   => $now + 3600,
        'iat'   => $now,
    ]);

    $base64UrlHeader  = str_replace(['+', '/', '='], ['-', '_', ''], base64_encode($header));
    $base64UrlPayload = str_replace(['+', '/', '='], ['-', '_', ''], base64_encode($payload));

    $signature = '';
    if (!openssl_sign($base64UrlHeader . '.' . $base64UrlPayload, $signature, $privateKey, OPENSSL_ALGO_SHA256)) {
        echo "SSL Error: " . openssl_error_string() . "\n";
        return null;
    }
    $base64UrlSignature = str_replace(['+', '/', '='], ['-', '_', ''], base64_encode($signature));

    $jwt = $base64UrlHeader . '.' . $base64UrlPayload . '.' . $base64UrlSignature;

    $ch = curl_init();
    curl_setopt($ch, CURLOPT_URL, $tokenUri);
    curl_setopt($ch, CURLOPT_POST, true);
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
    curl_setopt($ch, CURLOPT_SSL_VERIFYPEER, false);
    curl_setopt($ch, CURLOPT_TIMEOUT, 15);
    curl_setopt($ch, CURLOPT_CONNECTTIMEOUT, 5);
    curl_setopt($ch, CURLOPT_POSTFIELDS, http_build_query([
        'grant_type' => 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        'assertion'  => $jwt,
    ]));

    $response = curl_exec($ch);
    $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);

    if ($httpCode !== 200) {
        echo "Curl Error HTTP {$httpCode}: {$response}\n";
        return null;
    }

    $data = json_decode($response, true);
    if (!empty($data['access_token'])) {
        $cachedToken     = $data['access_token'];
        $expiresIn       = isset($data['expires_in']) ? (int)$data['expires_in'] : 3600;
        $cachedExpiresAt = time() + $expiresIn;
        return $cachedToken;
    }

    return null;
}

function getLastFCMStats(): array {
    return $GLOBALS['_last_fcm_stats'] ?? [
        'total'   => 0,
        'success' => 0,
        'cleaned' => 0,
    ];
}

function sendFCMNotificationNew($pdo, $messageText, $senderName, $villageId = '', $roomId = '') {
    $GLOBALS['_last_fcm_stats'] = [
        'total'   => 0,
        'success' => 0,
        'cleaned' => 0,
    ];
    try {
        $villageId = trim((string)$villageId);
        if ($villageId === '' || strtoupper($villageId) === 'ALL') {
            echo "❌ FCM Notifikasi: villageId tidak valid ('{$villageId}'), dibatalkan.\n";
            return false;
        }
        if (trim((string)$roomId) === '') {
            $roomId = 'GROUP_' . $villageId;
        }

        $accessToken = getFCMAccessTokenNew();
        if (!$accessToken) {
            echo "⚠️  FCM Notifikasi [{$villageId}]: Gagal mendapatkan Access Token dari serviceAccountKey.json\n";
            return false;
        }

        $config    = loadFCMServiceAccountConfig();
        $projectId = !empty($config['project_id']) ? $config['project_id'] : 'jimpitan-26fda';

        // Ambil token FCM unik milik warga aktif di desa ini saja
        $stmt = $pdo->prepare("
            SELECT DISTINCT fcmToken
            FROM users
            WHERE fcmToken IS NOT NULL
              AND TRIM(fcmToken) != ''
              AND villageId = :villageId
              AND (status IS NULL OR TRIM(status) = '' OR UPPER(TRIM(status)) = 'ACTIVE')
              AND (
                  statusHidup IS NULL
                  OR TRIM(statusHidup) = ''
                  OR LOWER(TRIM(statusHidup)) IN ('aktif', 'hidup')
              )
        ");
        $stmt->execute([':villageId' => $villageId]);
        $tokens = $stmt->fetchAll(PDO::FETCH_COLUMN);

        if (empty($tokens)) {
            echo "ℹ️  FCM Notifikasi [{$villageId}]: Tidak ada user aktif dengan fcmToken.\n";
            return false;
        }

        $fcmUrl       = "https://fcm.googleapis.com/v1/projects/{$projectId}/messages:send";
        $bodyText     = mb_strlen($messageText) > 100 ? mb_substr($messageText, 0, 97) . '...' : $messageText;
        $successCount = 0;
        $invalidTokens = [];

        // Kirim secara paralel per batch (25 perangkat sekaligus) agar cepat & tidak timeout
        $batchSize = 25;
        $batches   = array_chunk($tokens, $batchSize);

        foreach ($batches as $batch) {
            $mh      = curl_multi_init();
            $handles = [];

            foreach ($batch as $idx => $rawToken) {
                $token = trim((string)$rawToken);
                if ($token === '') {
                    continue;
                }

                $payload = [
                    'message' => [
                        'token' => $token,
                        'notification' => [
                            'title' => $senderName,
                            'body'  => $bodyText,
                        ],
                        'data' => [
                            'action'       => 'OPEN_CHAT',
                            'senderUid'    => 'SYSTEM',
                            'sender_uid'   => 'SYSTEM',
                            'senderName'   => $senderName,
                            'sender_name'  => $senderName,
                            'uid'          => 'SYSTEM',
                            'name'         => $senderName,
                            'type'         => 'chat',
                            'villageId'    => $villageId,
                            'village_id'   => $villageId,
                            'roomId'       => $roomId,
                            'room_id'      => $roomId,
                            'id'           => $roomId,
                            'click_action' => 'FLUTTER_NOTIFICATION_CLICK',
                        ],
                        'android' => [
                            'priority'     => 'high',
                            'notification' => [
                                'channelId'             => 'high_importance_channel',
                                'sound'                 => 'default',
                                'defaultVibrateTimings' => true,
                            ],
                        ],
                    ],
                ];

                $ch = curl_init();
                curl_setopt($ch, CURLOPT_URL, $fcmUrl);
                curl_setopt($ch, CURLOPT_POST, true);
                curl_setopt($ch, CURLOPT_HTTPHEADER, [
                    'Authorization: Bearer ' . $accessToken,
                    'Content-Type: application/json',
                ]);
                curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
                curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($payload));
                curl_setopt($ch, CURLOPT_TIMEOUT, 8);
                curl_setopt($ch, CURLOPT_CONNECTTIMEOUT, 4);
                curl_setopt($ch, CURLOPT_SSL_VERIFYPEER, false);

                curl_multi_add_handle($mh, $ch);
                $handles[$idx] = ['ch' => $ch, 'token' => $token];
            }

            $running = null;
            do {
                $mrc = curl_multi_exec($mh, $running);
                if ($running > 0) {
                    curl_multi_select($mh, 1.0);
                }
            } while ($running > 0 && $mrc === CURLM_OK);

            foreach ($handles as $item) {
                $ch       = $item['ch'];
                $token    = $item['token'];
                $response = curl_multi_getcontent($ch);
                $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);

                if ($httpCode === 200) {
                    $successCount++;
                } elseif ($httpCode === 404 || $httpCode === 400) {
                    $respData = json_decode((string)$response, true);
                    $errCode  = $respData['error']['details'][0]['errorCode'] ?? ($respData['error']['status'] ?? '');
                    $errMsg   = $respData['error']['message'] ?? '';
                    if (
                        $httpCode === 404
                        || stripos((string)$errCode, 'UNREGISTERED') !== false
                        || stripos((string)$errMsg, 'not a valid FCM registration token') !== false
                        || stripos((string)$errMsg, 'Requested entity was not found') !== false
                    ) {
                        $invalidTokens[] = $token;
                    }
                }

                curl_multi_remove_handle($mh, $ch);
                curl_close($ch);
            }

            curl_multi_close($mh);
        }

        // Bersihkan otomatis token FCM yang sudah tidak valid / uninstall agar tidak membebani cron berikutnya
        $cleanedCount = 0;
        if (!empty($invalidTokens)) {
            $uniqueInvalid = array_unique($invalidTokens);
            try {
                $stmtClean = $pdo->prepare("UPDATE users SET fcmToken = NULL WHERE villageId = :villageId AND fcmToken = :token");
                foreach ($uniqueInvalid as $deadToken) {
                    $stmtClean->execute([
                        ':villageId' => $villageId,
                        ':token'     => $deadToken,
                    ]);
                }
                $cleanedCount = count($uniqueInvalid);
                echo "🧹 FCM Cleanup [{$villageId}]: {$cleanedCount} token tidak valid dibersihkan.\n";
            } catch (Throwable $cleanupErr) {
                error_log("FCM token cleanup failed ({$villageId}): " . $cleanupErr->getMessage());
            }
        }

        $GLOBALS['_last_fcm_stats'] = [
            'total'   => count($tokens),
            'success' => $successCount,
            'cleaned' => $cleanedCount,
        ];

        echo "✅ FCM Notifikasi [{$villageId}]: Berhasil dikirim ke {$successCount}/" . count($tokens) . " perangkat!\n";
        return true;

    } catch (Exception $e) {
        echo "❌ FCM Notifikasi Error [{$villageId}]: " . $e->getMessage() . "\n";
        return false;
    }
}
