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
 * Membangun pesan jadwal jaga hari ini secara terisolasi untuk 1 desa.
 * Hanya menyertakan warga yang masih aktif di tabel `users` (bukan keluar/pindah/tidak aktif/meninggal).
 *
 * @param PDO         $pdo
 * @param string      $villageId
 * @param string|null $villageTitle
 * @return array{hasOfficers: bool, count: int, message: string, error: bool}
 */
if (!function_exists('buildJadwalJaga')) {
    function buildJadwalJaga(PDO $pdo, string $villageId, ?string $villageTitle = null): array {
        $villageId = trim($villageId);
        if ($villageId === '' || strtoupper($villageId) === 'ALL') {
            return ['hasOfficers' => false, 'count' => 0, 'message' => '', 'error' => true];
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
            $hariEng  = date('l');
            $hariInd  = $hariIndo[$hariEng] ?? $hariEng;
            $tanggal  = date('j');
            $bulanEng = date('F');
            $bulanInd = $bulanIndo[$bulanEng] ?? $bulanEng;
            $tahun    = date('Y');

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

            // Ambil data dari tabel schedules yang masih berstatus warga aktif di tabel users
            $stmt = $pdo->prepare("
                SELECT DISTINCT COALESCE(NULLIF(TRIM(u.name), ''), s.namaLengkap) AS name
                FROM schedules s
                INNER JOIN users u
                    ON (
                        (u.nik IS NOT NULL AND TRIM(u.nik) != '' AND TRIM(u.nik) = TRIM(s.nik))
                        OR TRIM(u.uid) = TRIM(s.nik)
                    )
                   AND u.villageId = s.villageId
                WHERE s.hari = :shift
                  AND s.villageId = :villageId
                  AND (u.status IS NULL OR TRIM(u.status) = '' OR UPPER(TRIM(u.status)) = 'ACTIVE')
                  AND (
                      u.statusHidup IS NULL
                      OR TRIM(u.statusHidup) = ''
                      OR LOWER(TRIM(u.statusHidup)) IN ('aktif', 'hidup')
                  )
                ORDER BY name ASC
            ");
            $stmt->execute([
                ':shift'     => $hariInd,
                ':villageId' => $villageId,
            ]);
            $users = $stmt->fetchAll(PDO::FETCH_ASSOC);
            $count = count($users);

            $pesan  = "⏰ *JADWAL JAGA HARI INI*\n";
            $pesan .= "━━━━━━━━━━━━━━━━━━━━\n";
            $pesan .= "📅 *" . escapeMarkdown($hariInd . ", " . $tanggal . " " . $bulanInd . " " . $tahun) . "*\n\n";

            if ($count > 0) {
                $pesan .= "👥 *Daftar Petugas Jaga:*\n";
                $no = 1;
                foreach ($users as $user) {
                    $nama = escapeMarkdown($user['name'] ?? '');
                    if ($nama === '') {
                        continue;
                    }
                    $pesan .= $no . ". " . $nama . "\n";
                    $no++;
                }
            } else {
                $pesan .= "❌ Tidak ada petugas jaga hari ini.\n";
            }

            $pesan .= "\n━━━━━━━━━━━━━━━━━━━━\n";
            $pesan .= "🌟 *Selamat melaksanakan tugas*\n";
            if (!empty($villageTitle)) {
                $pesan .= "🏡 *" . escapeMarkdown($villageTitle) . "*\n\n";
            }
            $pesan .= "📲 *Link Download (Play Store):*\n";
            $pesan .= "https://play.google.com/store/apps/details?id=jimpitan.appsbee.my.id\n\n";
            $pesan .= "⚠️ *PENTING - WAJIB SCAN QR*\n";
            $pesan .= "Dihimbau kepada petugas jimpitan:\n";
            $pesan .= "• *WAJIB SCAN QR CODE*\n";
            $pesan .= "• Jumlah uang yang disetor *HARUS SAMA* dengan jumlah yang di *SCAN*\n";
            $pesan .= "• _Tidak boleh lebih dan tidak boleh kurang_\n";
            $pesan .= "\n━━━━━━━━━━━━━━━━━━━━\n";
            $pesan .= "_Pesan Otomatis dari System_";

            return [
                'hasOfficers' => ($count > 0),
                'count'       => $count,
                'message'     => $pesan,
                'error'       => false,
            ];

        } catch (Throwable $e) {
            error_log("Error in buildJadwalJaga ({$villageId}): " . $e->getMessage());
            $pesan  = "❌ *Error*\n\n";
            $pesan .= "Terjadi kesalahan saat mengambil data jadwal jaga.\n";
            $pesan .= "Silakan coba lagi nanti.\n\n";
            $pesan .= "_- Pesan Otomatis dari System -_";
            return [
                'hasOfficers' => false,
                'count'       => 0,
                'message'     => $pesan,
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

    $result = buildJadwalJaga($pdo, $reqVillageId, null);
    if (!headers_sent()) {
        header('Content-Type: text/plain; charset=utf-8');
        header('Cache-Control: no-cache, must-revalidate');
    }
    echo $result['message'];
    exit;
}
