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
 * Membangun laporan jimpitan harian (kemarin/semalam) secara terisolasi untuk 1 desa.
 *
 * @param PDO         $pdo
 * @param string      $villageId
 * @param string|null $villageTitle
 * @param string|null $targetDate   Format YYYY-MM-DD (default: kemarin)
 * @return array{hasActivity: bool, message: string, error: bool}
 */
if (!function_exists('buildLaporanJimpitan')) {
    function buildLaporanJimpitan(PDO $pdo, string $villageId, ?string $villageTitle = null, ?string $targetDate = null): array {
        $villageId = trim($villageId);
        if ($villageId === '' || strtoupper($villageId) === 'ALL') {
            return ['hasActivity' => false, 'message' => '', 'error' => true];
        }

        $hariIndo = [
            'Sunday'    => 'Minggu',
            'Monday'    => 'Senin',
            'Tuesday'   => 'Selasa',
            'Wednesday' => 'Rabu',
            'Thursday'  => 'Kamis',
            'Friday'    => 'Jumat',
            'Saturday'  => 'Sabtu',
        ];

        $bulanIndo = [
            'January'   => 'Januari',
            'February'  => 'Februari',
            'March'     => 'Maret',
            'April'     => 'April',
            'May'       => 'Mei',
            'June'      => 'Juni',
            'July'      => 'Juli',
            'August'    => 'Agustus',
            'September' => 'September',
            'October'   => 'Oktober',
            'November'  => 'November',
            'December'  => 'Desember',
        ];

        try {
            if ($targetDate === null || !preg_match('/^\d{4}-\d{2}-\d{2}$/', $targetDate)) {
                $targetDate = (new DateTime('yesterday'))->format('Y-m-d');
            }

            $targetDateTime = new DateTime($targetDate);
            $hariEng        = $targetDateTime->format('l');
            $hariInd        = $hariIndo[$hariEng] ?? $hariEng;
            $tgl            = $targetDateTime->format('j');
            $bulanEng       = $targetDateTime->format('F');
            $bulanInd       = $bulanIndo[$bulanEng] ?? $bulanEng;
            $tahun          = $targetDateTime->format('Y');
            $tanggalLengkap = "{$hariInd}, {$tgl} {$bulanInd} {$tahun}";

            // Ambil nama Desa/RT jika belum dikirim dari pemanggil
            if ($villageTitle === null || trim($villageTitle) === '') {
                $villageTitle = '';
                try {
                    $stmtV = $pdo->prepare("SELECT name FROM villages WHERE id = :villageId LIMIT 1");
                    $stmtV->execute([':villageId' => $villageId]);
                    $vRow = $stmtV->fetch(PDO::FETCH_ASSOC);
                    if ($vRow && !empty($vRow['name'])) {
                        $villageTitle = trim((string)$vRow['name']);
                    }
                } catch (Throwable $e) {}
            }

            // =========================================================================
            // 1. DATA JIMPITAN FISIK RONDA LAPANGAN (HANYA KK AKTIF DI DESA INI)
            // =========================================================================
            $stmtFisik = $pdo->prepare("
                SELECT
                    m.uniqueCode AS code_id,
                    m.name AS kk_name,
                    COALESCE(SUM(r.amount), 0) AS jumlah_nominal,
                    COUNT(r.id) AS jumlah_scan,
                    SUM(CASE WHEN r.type = 'MANUAL' THEN 1 ELSE 0 END) AS manual_count,
                    SUM(CASE WHEN r.type = 'JIMPITAN' OR r.type IS NULL OR r.type = '' THEN 1 ELSE 0 END) AS qr_count
                FROM users m
                LEFT JOIN jimpitan_history r ON (
                    m.uniqueCode = r.kkId
                    OR (r.kkId IS NOT NULL AND (r.kkId = m.familyId OR r.kkId = m.noKK))
                )
                AND r.date = :targetDate
                AND r.villageId = :villageId
                AND (r.type IS NULL OR r.type = '' OR r.type != 'TAGIHAN')
                WHERE m.statusHubungan = 'Kepala Keluarga'
                  AND m.villageId = :villageId
                  AND (m.status IS NULL OR TRIM(m.status) = '' OR UPPER(TRIM(m.status)) = 'ACTIVE')
                  AND (
                      m.statusHidup IS NULL
                      OR TRIM(m.statusHidup) = ''
                      OR LOWER(TRIM(m.statusHidup)) IN ('aktif', 'hidup')
                  )
                GROUP BY m.uniqueCode, m.name
                ORDER BY m.uniqueCode ASC
            ");
            $stmtFisik->execute([
                ':targetDate' => $targetDate,
                ':villageId'  => $villageId,
            ]);
            $dataFisik = $stmtFisik->fetchAll(PDO::FETCH_ASSOC);

            $totalFisikNominal = (int) array_sum(array_column($dataFisik, 'jumlah_nominal'));
            $totalQrCount      = (int) array_sum(array_column($dataFisik, 'qr_count'));
            $totalManualCount  = (int) array_sum(array_column($dataFisik, 'manual_count'));
            $totalKk           = count($dataFisik);

            $dataKosong = [];
            foreach ($dataFisik as $row) {
                if ((int)$row['jumlah_nominal'] === 0) {
                    $dataKosong[] = $row;
                }
            }
            $totalKosong = count($dataKosong);
            $totalTerisi = $totalKk - $totalKosong;

            // =========================================================================
            // 2. DATA PETUGAS JIMPITAN RONDA (HANYA SCAN QR ASLI / REKOR SCAN)
            // =========================================================================
            $stmtPetugas = $pdo->prepare("
                SELECT
                    COALESCE(NULLIF(TRIM(r.scannedByName), ''), NULLIF(TRIM(u.name), ''), r.scannedBy, 'Petugas Ronda') AS nama_petugas,
                    COUNT(*) AS qr_scan_count
                FROM jimpitan_history r
                LEFT JOIN users u ON r.scannedBy = u.uid
                WHERE r.date = :targetDate
                  AND r.villageId = :villageId
                  AND (r.type = 'JIMPITAN' OR r.type IS NULL OR r.type = '')
                GROUP BY nama_petugas
                HAVING qr_scan_count > 0
                ORDER BY qr_scan_count DESC, nama_petugas ASC
            ");
            $stmtPetugas->execute([
                ':targetDate' => $targetDate,
                ':villageId'  => $villageId,
            ]);
            $dataPetugas = $stmtPetugas->fetchAll(PDO::FETCH_ASSOC);

            // Ambil total scan manual untuk disatukan sebagai 'Scan Manual'
            $stmtManual = $pdo->prepare("
                SELECT COUNT(id) AS total_manual
                FROM jimpitan_history
                WHERE date = :targetDate
                  AND villageId = :villageId
                  AND type = 'MANUAL'
            ");
            $stmtManual->execute([
                ':targetDate' => $targetDate,
                ':villageId'  => $villageId,
            ]);
            $rowManual       = $stmtManual->fetch(PDO::FETCH_ASSOC);
            $totalManualScan = $rowManual ? (int)$rowManual['total_manual'] : $totalManualCount;

            // =========================================================================
            // 3. DATA PELUNASAN TAGIHAN JIMPITAN (NON-FISIK / VIA APLIKASI / BENDAHARA)
            // =========================================================================
            $stmtTagihan = $pdo->prepare("
                SELECT
                    r.id,
                    r.amount
                FROM jimpitan_history r
                WHERE r.date = :targetDate
                  AND r.villageId = :villageId
                  AND r.type = 'TAGIHAN'
            ");
            $stmtTagihan->execute([
                ':targetDate' => $targetDate,
                ':villageId'  => $villageId,
            ]);
            $dataTagihan = $stmtTagihan->fetchAll(PDO::FETCH_ASSOC);

            $totalTagihanNominal = (int) array_sum(array_column($dataTagihan, 'amount'));
            $jumlahPelunasan     = count($dataTagihan);
            $grandTotalKas       = $totalFisikNominal + $totalTagihanNominal;

            // Deteksi apakah ada aktivitas jimpitan semalam & apakah desa aktif menjalankan jimpitan (7 hari terakhir)
            $hasActivity = ($totalQrCount > 0 || $totalManualScan > 0 || $totalFisikNominal > 0 || $jumlahPelunasan > 0);
            $hasRecentJimpitan = $hasActivity;
            if (!$hasRecentJimpitan) {
                $stmtRecent = $pdo->prepare("
                    SELECT 1
                    FROM jimpitan_history
                    WHERE villageId = :villageId
                      AND date >= DATE_SUB(CURDATE(), INTERVAL 7 DAY)
                    LIMIT 1
                ");
                $stmtRecent->execute([':villageId' => $villageId]);
                $hasRecentJimpitan = (bool)$stmtRecent->fetchColumn();
            }

            // =========================================================================
            // 4. PENYUSUNAN FORMAT PESAN (RINGKAS & PADAT)
            // =========================================================================
            $pesan = "📊 *LAPORAN JIMPITAN*\n";
            if (!empty($villageTitle)) {
                $pesan .= "🏡 *" . escapeMarkdown($villageTitle) . "*\n";
            }
            $pesan .= "━━━━━━━━━━━━━━━━━━━━\n";
            $pesan .= "📅 *" . escapeMarkdown($tanggalLengkap) . "* _(Semalam)_\n";
            $pesan .= "💰 *Jumlah Jimpitan:* Rp " . number_format($totalFisikNominal, 0, ',', '.') . "\n";
            if ($totalTagihanNominal > 0) {
                $pesan .= "💳 *Pelunasan Tagihan:* Rp " . number_format($totalTagihanNominal, 0, ',', '.') . "\n";
                $pesan .= "💵 *Total Kas:* Rp " . number_format($grandTotalKas, 0, ',', '.') . "\n";
            }
            $pesan .= "📦 *Kotak Terisi:* " . $totalTerisi . " dari " . $totalKk . " KK\n";

            // Daftar kotak kosong / informasi tidak ada pengambilan semalam
            $pesan .= "\n━━━━━━━━━━━━━━━━━━━━\n";
            if ($totalQrCount === 0 && $totalManualScan === 0 && $totalFisikNominal === 0) {
                $pesan .= "⚠️ *Tidak ada pengambilan / scan jimpitan semalam.*\n";
                $pesan .= "_(Kemungkinan karena hujan, libur, atau petugas berhalangan)_\n";
            } else {
                $pesan .= "📋 *Jimpitan Kosong (" . $totalKosong . " KK):*\n";
                if ($totalKosong > 0) {
                    $no = 1;
                    foreach ($dataKosong as $user) {
                        $code_id = escapeMarkdown($user['code_id'] ?? '');
                        $kk_name = escapeMarkdown($user['kk_name'] ?? '');
                        $pesan .= $no . ". *" . $code_id . "* - " . $kk_name . "\n";
                        $no++;
                    }
                } else {
                    $pesan .= "✅ *Semua kotak terisi (100%).*\n";
                }
            }

            // Daftar petugas (Rekor Scan QR) & Scan Manual
            $pesan .= "\n━━━━━━━━━━━━━━━━━━━━\n";
            $pesan .= "👤 *Petugas Jimpitan:*\n";
            if ($dataPetugas && count($dataPetugas) > 0) {
                $no_petugas = 1;
                foreach ($dataPetugas as $petugas) {
                    $nama_u   = escapeMarkdown($petugas['nama_petugas'] ?? '');
                    $qr_count = (int)$petugas['qr_scan_count'];
                    $pesan .= $no_petugas . ". *" . $nama_u . "* (" . $qr_count . " rumah)\n";
                    $no_petugas++;
                }
            } elseif ($totalManualScan === 0) {
                $pesan .= "• Tidak ada data petugas ronda tercatat.\n";
            }

            if ($totalManualScan > 0) {
                $pesan .= "• *Scan Manual* (" . $totalManualScan . " rumah)\n";
            }

            // Penutup & Link Download Play Store
            $pesan .= "\n━━━━━━━━━━━━━━━━━━━━\n";
            $pesan .= "📲 *Download Aplikasi (Play Store):*\n";
            $pesan .= "https://play.google.com/store/apps/details?id=jimpitan.appsbee.my.id\n\n";
            $pesan .= "_Pesan Otomatis dari System_";

            return [
                'hasActivity'       => $hasActivity,
                'hasRecentJimpitan' => $hasRecentJimpitan,
                'message'           => $pesan,
                'error'             => false,
            ];

        } catch (Throwable $e) {
            error_log("Error in buildLaporanJimpitan ({$villageId}): " . $e->getMessage());
            $pesan  = "❌ *Error*\n\n";
            $pesan .= "Terjadi kesalahan saat mengambil data jimpitan.\n";
            $pesan .= "Silakan coba lagi nanti.\n\n";
            $pesan .= "_- Pesan Otomatis dari System -_";
            return [
                'hasActivity' => false,
                'message'     => $pesan,
                'error'       => true,
            ];
        }
    }
}

// Mode akses langsung (HTTP / CLI) atau include legacy
$included_files = get_included_files();
$isDirectCall   = (realpath($included_files[0]) === realpath(__FILE__));

if ($isDirectCall) {
    $reqVillageId = isset($_GET['villageId']) && trim((string)$_GET['villageId']) !== ''
        ? trim((string)$_GET['villageId'])
        : (function_exists('get_konfigurasi') ? get_konfigurasi('WA_GROUP_VILLAGE_ID', 'village_001') : 'village_001');
    $reqDate = isset($_GET['date']) && preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)$_GET['date'])
        ? (string)$_GET['date']
        : null;

    $result = buildLaporanJimpitan($pdo, $reqVillageId, null, $reqDate);
    if (!headers_sent()) {
        header('Content-Type: text/plain; charset=utf-8');
        header('Cache-Control: no-cache, must-revalidate');
    }
    echo $result['message'];
    exit;
}
