<?php
require_once __DIR__ . '/db.php';
require_once __DIR__ . '/get_konfigurasi.php';
date_default_timezone_set('Asia/Jakarta');

if (!function_exists('escapeMarkdown')) {
    function escapeMarkdown($text) {
        return trim((string)$text);
    }
}

/**
 * Membangun laporan rekapitulasi tagihan jimpitan bulan kemarin secara terisolasi untuk 1 desa.
 * Hanya menghitung Kepala Keluarga yang masih aktif (`status` & `statusHidup` aktif).
 *
 * @param PDO         $pdo
 * @param string      $villageId
 * @param string|null $villageTitle
 * @param string|null $targetMonthYm  Format YYYY-MM (default: bulan kemarin)
 * @return array{hasActivity: bool, hasTariff: bool, totalKk: int, message: string, error: bool}
 */
if (!function_exists('buildLaporanTagihan')) {
    function buildLaporanTagihan(PDO $pdo, string $villageId, ?string $villageTitle = null, ?string $targetMonthYm = null): array {
        $villageId = trim($villageId);
        if ($villageId === '' || strtoupper($villageId) === 'ALL') {
            return ['hasActivity' => false, 'hasTariff' => false, 'totalKk' => 0, 'message' => '', 'error' => true];
        }

        $namaBulan = [
            'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
            'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
        ];

        try {
            if ($targetMonthYm !== null && preg_match('/^\d{4}-\d{2}$/', $targetMonthYm)) {
                $lastMonth = new DateTime($targetMonthYm . '-01');
            } else {
                $lastMonth = new DateTime('first day of last month');
            }

            $prevMonth   = $lastMonth->format('Y-m');
            $bulanTeks   = $namaBulan[(int)$lastMonth->format('n') - 1] . ' ' . $lastMonth->format('Y');
            $daysInMonth = (int)$lastMonth->format('t');

            // Ambil nama Desa/RT jika belum dikirim dari pemanggil
            if ($villageTitle === null || trim($villageTitle) === '') {
                $villageTitle = 'Lingkungan Kita';
                try {
                    $stmtV = $pdo->prepare("SELECT name FROM villages WHERE id = :villageId LIMIT 1");
                    $stmtV->execute([':villageId' => $villageId]);
                    $vRow = $stmtV->fetch(PDO::FETCH_ASSOC);
                    if ($vRow && !empty($vRow['name'])) {
                        $villageTitle = trim((string)$vRow['name']);
                    }
                } catch (Throwable $e) {}
            }

            $safeVillageTitle = escapeMarkdown($villageTitle);

            // 1. Dapatkan tarif jimpitan harian yang aktif untuk desa ini
            $stmtTarif = $pdo->prepare("
                SELECT id, amount
                FROM tariffs
                WHERE villageId = :villageId
                  AND (isActive = 1 OR isActive IS NULL)
                  AND (LOWER(name) = 'jimpitan' OR LOWER(type) = 'harian')
                ORDER BY CASE WHEN LOWER(type) = 'harian' THEN 0 ELSE 1 END, id ASC
                LIMIT 1
            ");
            $stmtTarif->execute([':villageId' => $villageId]);
            $tarifRow  = $stmtTarif->fetch(PDO::FETCH_ASSOC);
            $hasTariff = (bool)$tarifRow;
            $tarif     = $tarifRow ? (int)$tarifRow['amount'] : 500;

            if ($tarif <= 0) {
                $hasTariff = false;
            }

            // Total tagihan seharusnya selama sebulan
            $totalTagihanSeharusnya = $tarif * $daysInMonth;

            // 2. Ambil seluruh KK aktif + total scan/pembayaran bulan kemarin dalam 1 query (hindari N+1)
            $stmtData = $pdo->prepare("
                SELECT
                    m.uid,
                    m.uniqueCode AS code_id,
                    m.familyId AS family_id,
                    m.noKK AS no_kk,
                    m.name AS kk_name,
                    COALESCE(SUM(r.amount), 0) AS total_scanned,
                    COUNT(r.id) AS scan_count
                FROM users m
                LEFT JOIN jimpitan_history r
                    ON r.villageId = :villageId
                   AND r.date LIKE :prevMonth
                   AND (
                       (m.uniqueCode IS NOT NULL AND TRIM(m.uniqueCode) != '' AND r.kkId = m.uniqueCode)
                       OR (m.familyId IS NOT NULL AND TRIM(m.familyId) != '' AND r.kkId = m.familyId)
                       OR (m.noKK IS NOT NULL AND TRIM(m.noKK) != '' AND r.kkId = m.noKK)
                   )
                WHERE m.statusHubungan = 'Kepala Keluarga'
                  AND m.villageId = :villageId
                  AND (m.status IS NULL OR TRIM(m.status) = '' OR UPPER(TRIM(m.status)) = 'ACTIVE')
                  AND (
                      m.statusHidup IS NULL
                      OR TRIM(m.statusHidup) = ''
                      OR LOWER(TRIM(m.statusHidup)) IN ('aktif', 'hidup')
                  )
                GROUP BY m.uid, m.uniqueCode, m.familyId, m.noKK, m.name
                ORDER BY m.name ASC
            ");
            $stmtData->execute([
                ':villageId' => $villageId,
                ':prevMonth' => $prevMonth . '-%',
            ]);
            $rows = $stmtData->fetchAll(PDO::FETCH_ASSOC);

            $semuaWarga             = [];
            $adaTunggakan           = false;
            $totalMonthTransactions = 0;

            foreach ($rows as $row) {
                $totalScanned = (int)($row['total_scanned'] ?? 0);
                $scanCount    = (int)($row['scan_count'] ?? 0);
                $sisaTagihan  = $totalTagihanSeharusnya - $totalScanned;

                $totalMonthTransactions += $scanCount;

                $semuaWarga[] = [
                    'nama'         => escapeMarkdown($row['kk_name'] ?? ''),
                    'sisa_tagihan' => $sisaTagihan,
                    'scan_count'   => $scanCount,
                ];

                if ($sisaTagihan > 0) {
                    $adaTunggakan = true;
                }
            }

            $totalKk     = count($semuaWarga);
            $hasActivity = ($hasTariff && $totalKk > 0 && $totalMonthTransactions > 0);

            if ($totalKk > 0) {
                $message  = "📢 *INFORMASI TAGIHAN JIMPITAN*\n";
                $message .= "━━━━━━━━━━━━━━━━━━━━\n";
                if ($safeVillageTitle !== '') {
                    $message .= "🏡 *{$safeVillageTitle}*\n\n";
                }
                $message .= "🗓 Bulan: *{$bulanTeks}*\n";
                $message .= "ℹ️ Info Tagihan: {$daysInMonth} hari x Rp " . number_format($tarif, 0, ',', '.') . " = Rp " . number_format($totalTagihanSeharusnya, 0, ',', '.') . "\n\n";
                $message .= "📋 Berikut adalah rekapitulasi tagihan jimpitan warga:\n\n";

                $message .= "```\n";
                $no = 1;
                foreach ($semuaWarga as $w) {
                    $colNo      = str_pad($no . '.', 3, ' ', STR_PAD_RIGHT);
                    $namaPendek = mb_substr($w['nama'], 0, 18);
                    $padLen     = max(0, 18 - mb_strlen($namaPendek));
                    $colNama    = $namaPendek . str_repeat(' ', $padLen);

                    if ($w['sisa_tagihan'] > 0) {
                        $nominalStr = number_format($w['sisa_tagihan'], 0, ',', '.');
                        $colNominal = str_pad($nominalStr, 6, ' ', STR_PAD_LEFT);
                        $message .= $colNo . ' ' . $colNama . ' Rp' . $colNominal . "\n";
                    } else {
                        $message .= $colNo . ' ' . $colNama . "   LUNAS\n";
                    }
                    $no++;
                }
                $message .= "```\n";

                $message .= "\n━━━━━━━━━━━━━━━━━━━━\n";
                if ($adaTunggakan) {
                    $message .= "💡 _Mohon untuk segera melunasi sisa tagihan tersebut. Abaikan pesan ini jika merasa sudah membayar lunas. Terima kasih._\n\n";
                } else {
                    $message .= "✨ _Alhamdulillah, seluruh tagihan warga bulan {$bulanTeks} telah lunas. Terima kasih atas partisipasi aktif seluruh warga {$safeVillageTitle}!_ ✨\n\n";
                }
                $message .= "🙏🏻 *- Pengurus {$safeVillageTitle} -*";
            } else {
                $message  = "🎉 *INFORMASI JIMPITAN*\n";
                $message .= "━━━━━━━━━━━━━━━━━━━━\n\n";
                $message .= "🗓 Bulan: *{$bulanTeks}*\n\n";
                $message .= "Belum ada data warga aktif di sistem.\n\n";
                $message .= "━━━━━━━━━━━━━━━━━━━━\n";
                $message .= "🙏🏻 *- Pengurus {$safeVillageTitle} -*";
            }

            return [
                'hasActivity' => $hasActivity,
                'hasTariff'   => $hasTariff,
                'totalKk'     => $totalKk,
                'message'     => $message,
                'error'       => false,
            ];

        } catch (Throwable $e) {
            error_log("Error in buildLaporanTagihan ({$villageId}): " . $e->getMessage());
            $message  = "❌ *Error*\n\n";
            $message .= "Terjadi kesalahan saat mengambil data tagihan.\n";
            $message .= "Silakan coba lagi nanti.\n\n";
            $message .= "_- Pesan Otomatis dari System -_";
            return [
                'hasActivity' => false,
                'hasTariff'   => false,
                'totalKk'     => 0,
                'message'     => $message,
                'error'       => true,
            ];
        }
    }
}

// Mode akses langsung (HTTP / CLI)
$included_files = get_included_files();
$isDirectCall   = (realpath($included_files[0]) === realpath(__FILE__));

if ($isDirectCall) {
    $reqVillageId = isset($_GET['villageId']) && trim((string)$_GET['villageId']) !== ''
        ? trim((string)$_GET['villageId'])
        : (function_exists('get_konfigurasi') ? get_konfigurasi('WA_GROUP_VILLAGE_ID', 'village_001') : 'village_001');
    $reqMonth = isset($_GET['month']) && preg_match('/^\d{4}-\d{2}$/', (string)$_GET['month'])
        ? (string)$_GET['month']
        : null;

    $result = buildLaporanTagihan($pdo, $reqVillageId, null, $reqMonth);
    if (!headers_sent()) {
        header('Content-Type: text/plain; charset=utf-8');
        header('Cache-Control: no-cache, must-revalidate');
    }
    echo $result['message'];
    exit;
}
