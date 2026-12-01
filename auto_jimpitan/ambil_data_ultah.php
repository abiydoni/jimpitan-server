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
 * Membangun pesan ucapan ulang tahun (jika ada warga aktif yang ultah hari ini)
 * atau pesan motivasi harian yang dipersonalisasi dengan nama desa masing-masing.
 *
 * @param PDO         $pdo
 * @param string      $villageId
 * @param string|null $villageTitle
 * @param bool        $fallbackMotivasi  Jika true dan tidak ada yang ultah, kembalikan pesan motivasi harian
 * @return array{hasBirthday: bool, count: int, message: string, error: bool}
 */
if (!function_exists('buildUcapanUltah')) {
    function buildUcapanUltah(PDO $pdo, string $villageId, ?string $villageTitle = null, bool $fallbackMotivasi = true): array {
        $villageId = trim($villageId);
        if ($villageId === '' || strtoupper($villageId) === 'ALL') {
            return ['hasBirthday' => false, 'count' => 0, 'message' => '', 'error' => true];
        }

        $bulanIndo = [
            '01' => 'Januari',
            '02' => 'Februari',
            '03' => 'Maret',
            '04' => 'April',
            '05' => 'Mei',
            '06' => 'Juni',
            '07' => 'Juli',
            '08' => 'Agustus',
            '09' => 'September',
            '10' => 'Oktober',
            '11' => 'November',
            '12' => 'Desember',
        ];

        try {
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
            $todayDay         = date('d');
            $todayMonth       = date('m');

            // Query warga AKTIF yang ulang tahun hari ini (mendukung format DD/MM/YYYY, DD-MM-YYYY, dan YYYY-MM-DD)
            $stmt = $pdo->prepare("
                SELECT name AS nama, tanggalLahir AS tgl_lahir
                FROM users
                WHERE villageId = :villageId
                  AND tanggalLahir IS NOT NULL
                  AND TRIM(tanggalLahir) != ''
                  AND (
                      (SUBSTRING(TRIM(tanggalLahir), 1, 2) = :day1 AND SUBSTRING(TRIM(tanggalLahir), 4, 2) = :month1)
                      OR
                      (SUBSTRING(TRIM(tanggalLahir), 6, 2) = :month2 AND SUBSTRING(TRIM(tanggalLahir), 9, 2) = :day2)
                  )
                  AND (status IS NULL OR TRIM(status) = '' OR UPPER(TRIM(status)) = 'ACTIVE')
                  AND (
                      statusHidup IS NULL
                      OR TRIM(statusHidup) = ''
                      OR LOWER(TRIM(statusHidup)) IN ('aktif', 'hidup')
                  )
                ORDER BY name ASC
            ");
            $stmt->execute([
                ':villageId' => $villageId,
                ':day1'      => $todayDay,
                ':month1'    => $todayMonth,
                ':month2'    => $todayMonth,
                ':day2'      => $todayDay,
            ]);
            $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

            $validBirthdays = [];
            foreach ($rows as $warga) {
                $rawTgl = trim((string)($warga['tgl_lahir'] ?? ''));
                $tglObj = date_create_from_format('d/m/Y', $rawTgl)
                    ?: date_create_from_format('d-m-Y', $rawTgl)
                    ?: date_create_from_format('Y-m-d', $rawTgl)
                    ?: date_create($rawTgl);

                if ($tglObj && date_format($tglObj, 'd') === $todayDay && date_format($tglObj, 'm') === $todayMonth) {
                    $validBirthdays[] = [
                        'nama'   => escapeMarkdown($warga['nama'] ?? ''),
                        'tgl'    => date_format($tglObj, 'd'),
                        'blnKey' => date_format($tglObj, 'm'),
                    ];
                }
            }

            if (count($validBirthdays) > 0) {
                $pesan  = "🎉 *SELAMAT ULANG TAHUN!* 🎂\n";
                $pesan .= "━━━━━━━━━━━━━━━━━━━━\n\n";
                $pesan .= "📅 *Hari ini ada yang berulang tahun:*\n\n";

                $no = 1;
                foreach ($validBirthdays as $item) {
                    $bln = $bulanIndo[$item['blnKey']] ?? $item['blnKey'];
                    $pesan .= $no . ". *" . $item['nama'] . "*\n";
                    $pesan .= "   🎂 Lahir: " . $item['tgl'] . " " . $bln . "\n\n";
                    $no++;
                }

                $pesan .= "━━━━━━━━━━━━━━━━━━━━\n";
                $pesan .= "🎈 *Semoga panjang umur, sehat selalu, dan bahagia!* ✨\n\n";
                $pesan .= "━━━━━━━━━━━━━━━━━━━━\n";
                $pesan .= "💐 *Salam hangat dari {$safeVillageTitle}!*\n\n";
                $pesan .= "_Pesan Otomatis dari System_";

                return [
                    'hasBirthday' => true,
                    'count'       => count($validBirthdays),
                    'message'     => $pesan,
                    'error'       => false,
                ];
            }

            // Tidak ada warga yang berulang tahun hari ini -> motivasi harian dinamis sesuai nama desa
            if (!$fallbackMotivasi) {
                $pesan  = "🎉 *SELAMAT ULANG TAHUN!* 🎂\n";
                $pesan .= "━━━━━━━━━━━━━━━━━━━━\n\n";
                $pesan .= "Tidak ada warga yang berulang tahun hari ini.\n\n";
                $pesan .= "━━━━━━━━━━━━━━━━━━━━\n";
                $pesan .= "💐 *Salam hangat dari {$safeVillageTitle}!*\n\n";
                $pesan .= "_Pesan Otomatis dari System_";

                return [
                    'hasBirthday' => false,
                    'count'       => 0,
                    'message'     => $pesan,
                    'error'       => false,
                ];
            }

            $motivasi = [
                "Selamat pagi warga {$safeVillageTitle}! Awali hari ini dengan senyuman dan semangat yang baru. Semoga hari ini membawa berkah untuk kita semua.",
                "Semangat pagi! Tidak ada keberhasilan tanpa kerja keras. Mari kita jadikan hari ini lebih baik dari hari kemarin.",
                "Selamat pagi! Tetap bersyukur atas apapun yang kita miliki hari ini. Semoga segala aktivitas hari ini selalu dilancarkan.",
                "Semangat pagi! Jadikan setiap tantangan hari ini sebagai batu loncatan menuju kesuksesan. Terus melangkah maju, warga {$safeVillageTitle}!",
                "Awali pagimu dengan rasa syukur dan secangkir semangat. Mari bina kerukunan dan saling peduli antar sesama warga {$safeVillageTitle}.",
                "Hari baru, semangat baru! Jangan lupa untuk selalu menebar kebaikan dan senyuman kepada sesama tetangga.",
                "Kerukunan dan kebersamaan adalah kunci lingkungan yang tenteram dan harmonis. Selamat beraktivitas untuk seluruh warga!",
                "Rezeki bukan hanya berupa uang, tetapi juga kesehatan, keluarga yang bahagia, dan tetangga yang baik. Selamat pagi dan selamat beraktivitas!",
                "Setiap pagi adalah kesempatan baru untuk menjadi pribadi yang lebih baik dan bermanfaat bagi sesama.",
                "Tetap jaga kesehatan, keselamatan, dan kebersihan lingkungan kita bersama. {$safeVillageTitle} bersih, sehat, dan kompak selalu!",
                "Mulailah hari dengan pikiran positif dan niat yang tulus. Apapun pekerjaanmu hari ini, kerjakanlah dengan sepenuh hati.",
                "Kebaikan kecil yang kita lakukan hari ini bisa membawa kebahagiaan besar bagi orang lain. Selamat pagi warga!",
                "Jangan biarkan kesulitan kemarin meredupkan semangatmu hari ini. Setiap hari baru menyimpan harapan baru.",
                "Lingkungan yang nyaman berawal dari kepedulian dan kehangatan warganya. Mari terus jaga silaturahmi antar warga {$safeVillageTitle}.",
                "Sukses itu bukan tentang seberapa cepat kita sampai, melainkan bagaimana kita terus melangkah tanpa menyerah. Semangat pagi!",
                "Syukurilah hembusan nafas di pagi hari ini. Semoga rezeki yang halal, berkah, dan berlimpah mengalir untuk keluarga kita.",
                "Jadikan hari ini penuh karya dan kebermanfaatan. Semangat menjemput rezeki untuk seluruh warga {$safeVillageTitle}!",
                "Tetangga adalah saudara terdekat kita saat berada di rumah. Jaga selalu toleransi, rasa hormat, dan tolong-menolong.",
                "Pagi yang cerah adalah berkah Tuhan yang luar biasa. Sambutlah dengan rasa optimis dan doa terbaik.",
                "Keluarga adalah rumah tempat kita kembali, dan tetangga adalah sahabat saat saling membutuhkan. Selamat beraktivitas bapak & ibu warga!",
                "Senyum di pagi hari adalah sedekah termudah yang bisa mencerahkan hari orang-orang di sekitar kita. Tebarkan senyuman!",
                "Waktu yang kita miliki hari ini adalah anugerah tak ternilai. Gunakan untuk hal-hal positif yang membangun kebaikan.",
                "Bekerja keras, berdoa ikhlas, dan jangan lupa beristirahat yang cukup. Semoga kesehatan selalu menyertai kita semua.",
                "Semangat gotong royong dan kepedulian sosial adalah identitas kebanggaan warga kita. Terus jaga persaudaraan di {$safeVillageTitle}!",
                "Tidak ada hari yang sia-sia jika kita mengisinya dengan amal baik dan senantiasa berprasangka baik pada takdir-Nya.",
                "Fokus pada apa yang bisa kita perbaiki dan berikan yang terbaik dalam setiap langkah hidup kita hari ini.",
                "Tetap semangat, sabar dalam ikhtiar, dan tawakal dalam doa. Semoga hari ini penuh dengan kemudahan dan kabar gembira.",
                "Selamat pagi! Mari kita wujudkan lingkungan {$safeVillageTitle} yang aman, damai, bersahaja, dan penuh berkah bagi seluruh warga.",
                "Sebaik-baik manusia adalah yang paling bermanfaat bagi orang lain. Selamat beraktivitas dan menebar manfaat!",
                "Jaga keharmonisan keluarga, jaga kerukunan tetangga. Bersama kita ciptakan lingkungan yang saling menguatkan.",
                "Kebahagiaan bukan didapat dari apa yang kita miliki, tetapi dari bagaimana kita mensyukuri dan membaginya. Selamat pagi!",
            ];

            // Pilih motivasi konsisten per hari berdasarkan tanggal + index agar variasi tetap segar setiap hari
            $index         = (int)date('j') % count($motivasi);
            $pesanMotivasi = $motivasi[$index];

            $pesan  = "✨ *MOTIVASI HARI INI* ✨\n";
            $pesan .= "━━━━━━━━━━━━━━━━━━━━\n\n";
            $pesan .= "_" . $pesanMotivasi . "_\n\n";
            $pesan .= "━━━━━━━━━━━━━━━━━━━━\n";
            $pesan .= "💐 *Salam hangat dari {$safeVillageTitle}!*\n\n";
            $pesan .= "_Pesan Otomatis dari System_";

            return [
                'hasBirthday' => false,
                'count'       => 0,
                'message'     => $pesan,
                'error'       => false,
            ];

        } catch (Throwable $e) {
            error_log("Error in buildUcapanUltah ({$villageId}): " . $e->getMessage());
            $pesan  = "❌ *Error*\n\n";
            $pesan .= "Terjadi kesalahan saat mengambil data ulang tahun.\n";
            $pesan .= "Silakan coba lagi nanti.\n\n";
            $pesan .= "_- Pesan Otomatis dari System -_";
            return [
                'hasBirthday' => false,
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

    $result = buildUcapanUltah($pdo, $reqVillageId, null, true);
    if (!headers_sent()) {
        header('Content-Type: text/plain; charset=utf-8');
        header('Cache-Control: no-cache, must-revalidate');
    }
    echo $result['message'];
    exit;
}
