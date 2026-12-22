/**
 * Sumber tunggal Firebase Realtime Database Security Rules.
 *
 * `database.rules.json` DIHASILKAN dari berkas ini (`npm run rules:build`) dan diuji lewat
 * simulator aturan (`testing/rulesSimulator.js`). Jangan menyunting JSON-nya langsung:
 * uji `rules.test.js` gagal bila JSON tidak sama dengan keluaran `buildRules()`.
 *
 * Model akses (per workspace `sr_studio_v3/<ws>`):
 *   - Belum login / bukan anggota → tidak bisa membaca maupun menulis apa pun.
 *   - `members/<uid>/role` = peran default workspace: 'master' | 'editor' | 'viewer'
 *     (nilai lama 'client' diperlakukan sebagai 'viewer').
 *   - `projectAccess/<proyek>/<uid>` = pengecualian per proyek: 'editor' | 'viewer' | 'lapangan'
 *     (Tim Lapangan: hanya melihat proyek + membuat laporan lapangan).
 *   - Peran efektif di proyek = Master → Master; selain itu pengecualian proyek bila ada,
 *     kalau tidak peran default.
 *   - Editor proyek → menyunting proyek itu (dokumen, revisi, membuang draf ke Sampah).
 *     Membuat proyek baru butuh peran default Editor (proyek baru belum punya pengecualian).
 *   - Peninjau → hanya membaca; menulis presence & log aktivitas miliknya saja.
 *   - Daftar harga (`priceLists`, `priceListData`): dibaca semua anggota, dikelola Master.
 *   - Laporan lapangan (`fieldReports`, `fieldPhotos`): dibaca semua anggota; dibuat Editor atau Tim
 *     Lapangan proyek itu, diubah/dihapus hanya oleh penulisnya atau Master.
 *   - Pengadaan (`procurement/<proyek>/<material>`): dibaca semua anggota; dikelola Editor proyek itu;
 *     Tim Lapangan proyek mencatat penerimaan material (milik sendiri).
 *   - Permintaan akses proyek (`accessRequests/<uid>/<proyek>`): anggota membuat/membatalkan miliknya
 *     (Editor atau Tim Lapangan, proyek harus ada); Master membaca semua & memutuskan (status).
 *   - Laporan error (`errors/<id>`): anggota menambah atas nama sendiri (tidak bisa mengubah/menghapus);
 *     hanya Master yang membaca & membersihkan. Ukuran pesan/jejak dibatasi.
 *   - Kop surat (`settings/company`): dibaca anggota, ditulis Master. Penomoran dokumen: penghitung
 *     `docCounters/<jenis>/<tahun>` hanya naik tepat 1 (Editor/Master; Master boleh mengatur), register
 *     `issuedDocs` hanya bisa ditambah (atas nama sendiri).
 *   - Riwayat perubahan per item (`itemHistory/<proyek>`): dibaca semua anggota; ditulis Editor
 *     proyek itu untuk entri MILIKNYA sendiri. Entri yang lebih tua dari masa simpan boleh dihapus
 *     siapa pun yang bisa menyunting proyek itu (pembersihan otomatis); seluruh riwayat sebuah draf
 *     boleh dibuang Editor-nya.
 *   - Master → akses penuh: anggota, izin proyek, hapus/pulihkan proyek, Sampah.
 *   - Pemilik (email terverifikasi = OWNER_EMAIL) boleh mengangkat dirinya menjadi Master
 *     pertama tanpa bantuan siapa pun.
 */

export const DEFAULT_OWNER_EMAIL = 'muhrafi118b@gmail.com';
export const WORKSPACE_ROLES = Object.freeze(['master', 'editor', 'viewer']);
export const PROJECT_ROLES = Object.freeze(['editor', 'viewer', 'lapangan']);
/** Masa simpan riwayat perubahan per item (180 hari). Sama dengan LIMITS.itemHistoryRetentionMs. */
export const ITEM_HISTORY_RETENTION_MS = 180 * 24 * 60 * 60 * 1000;

const quote = (text) => `'${String(text).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

export function buildRules({ ownerEmail = DEFAULT_OWNER_EMAIL } = {}) {
  const W = "root.child('sr_studio_v3').child($ws)";
  const role = `${W}.child('members').child(auth.uid).child('role').val()`;
  const isMember = `(auth != null && (${role} == 'master' || ${role} == 'editor' || ${role} == 'viewer' || ${role} == 'client'))`;
  const isMaster = `(auth != null && ${role} == 'master')`;
  const access = (id) => `${W}.child('projectAccess').child(${id}).child(auth.uid)`;
  // Izin edit pada proyek $id: Master, pengecualian 'editor', atau tanpa pengecualian + default Editor.
  const canEdit = (id = '$id') =>
    `(${isMaster} || (auth != null && (${access(id)}.val() == 'editor' || (!${access(id)}.exists() && ${role} == 'editor'))))`;
  const verified = 'auth.token.email_verified == true';
  const ownEmail = "newData.child('email').val() == auth.token.email";

  const memberRead = { '.read': isMember };
  // Laporan lapangan: dibuat Editor / Tim Lapangan proyek; penulis laporan (atau Master) saja yang boleh mengubah/menghapus.
  const canReport = `(${canEdit()} || (${isMember} && ${access('$id')}.val() == 'lapangan'))`;
  const report = `${W}.child('fieldReports').child($id).child($report)`;
  const ownReport = `(${isMaster} || ((!data.exists() || data.child('by').child('uid').val() == auth.uid) && (!newData.exists() || newData.child('by').child('uid').val() == auth.uid)))`;
  const ownReportPhotos = `(${isMaster} || !${report}.exists() || ${report}.child('by').child('uid').val() == auth.uid)`;
  const editable = { $id: { '.write': canEdit() } };
  const roleIn = (list, value = 'newData.val()') => `(${list.map((r) => `${value} == '${r}'`).join(' || ')})`;

  return {
    rules: {
      '.read': false,
      '.write': false,
      sr_studio_v3: {
        $ws: {
          // Master: akses penuh (menurun ke semua anak). Anggota lain diberi akses per cabang.
          // Cabang lain tanpa aturan (mis. sisa OTP versi 4.0: grants, security) hanya untuk Master.
          '.read': isMaster,
          '.write': isMaster,

          meta: memberRead,
          projects: {
            ...memberRead,
            // Editor boleh membuat & menyunting; menghapus hanya draf.
            $id: { '.write': `${canEdit()} && (newData.exists() || data.child('status').val() == 'draft')` },
          },
          docs: {
            ...memberRead,
            $id: {
              '.write': `${canEdit()} && (newData.exists() || !${W}.child('projects').child($id).exists() || ${W}.child('projects').child($id).child('status').val() == 'draft')`,
            },
          },
          revisions: { ...memberRead, ...editable },
          // Daftar harga satuan dasar per daerah/tahun: semua anggota membaca, hanya Master menulis.
          priceLists: memberRead,
          priceListData: memberRead,
          // Laporan lapangan per proyek (harian/mingguan) + foto terkompresi (data URL JPEG) terpisah.
          fieldReports: {
            ...memberRead,
            $id: {
              $report: {
                '.write': `${canReport} && ${ownReport}`,
                '.validate': "newData.hasChildren(['date', 'type', 'by']) && newData.child('date').isString() && newData.child('date').val().length == 10 && (newData.child('type').val() == 'harian' || newData.child('type').val() == 'mingguan')",
              },
            },
          },
          fieldPhotos: {
            ...memberRead,
            $id: {
              $report: {
                // Izin di tingkat laporan agar seluruh foto laporan bisa dihapus sekaligus.
                '.write': `${canReport} && ${ownReportPhotos}`,
                $photo: {
                  '.validate': "newData.isString() && newData.val().beginsWith('data:image/jpeg;base64,') && newData.val().length <= 700000",
                },
              },
            },
          },
          errors: {
            '.read': isMaster,
            $id: {
              '.write': `${isMember} && !data.exists() && newData.child('uid').val() == auth.uid`,
              '.validate': "newData.hasChildren(['at', 'message', 'uid']) && newData.child('at').val() == now && newData.child('message').isString() && newData.child('message').val().length <= 500 && (!newData.child('stack').exists() || (newData.child('stack').isString() && newData.child('stack').val().length <= 2000)) && (!newData.child('route').exists() || (newData.child('route').isString() && newData.child('route').val().length <= 200)) && (!newData.child('ua').exists() || (newData.child('ua').isString() && newData.child('ua').val().length <= 200))",
            },
          },
          accessRequests: {
            '.read': isMaster,
            $uid: {
              '.read': 'auth != null && auth.uid == $uid',
              $project: {
                // Pemohon hanya membuat/membatalkan miliknya (tanpa status); keputusan ditulis Master.
                '.write': `auth != null && auth.uid == $uid && ${isMember} && (!newData.exists() || !newData.child('status').exists())`,
                '.validate': `newData.hasChildren(['role', 'name', 'at']) && (newData.child('role').val() == 'editor' || newData.child('role').val() == 'lapangan') && newData.child('name').isString() && newData.child('name').val().length <= 60 && (newData.child('at').val() == now || newData.child('at').val() == data.child('at').val()) && ${W}.child('projects').child($project).exists() && (!newData.child('status').exists() || newData.child('status').val() == 'approved' || newData.child('status').val() == 'rejected')`,
              },
            },
          },
          settings: {
            ...memberRead,
            company: {
              '.write': isMaster,
              '.validate': "newData.hasChildren(['name']) && newData.child('name').isString() && newData.child('name').val().length <= 120",
              logo: { '.validate': "newData.isString() && newData.val().beginsWith('data:image/') && newData.val().length <= 400000" },
              signature: { '.validate': "newData.isString() && newData.val().beginsWith('data:image/') && newData.val().length <= 300000" },
            },
          },
          docCounters: {
            ...memberRead,
            $type: {
              $year: {
                '.write': `(${isMaster} || (auth != null && ${role} == 'editor'))`,
                '.validate': `newData.isNumber() && newData.val() >= 1 && newData.val() <= 999999 && (${isMaster} || (!data.exists() && newData.val() == 1) || (data.exists() && newData.val() == data.val() + 1))`,
              },
            },
          },
          issuedDocs: {
            ...memberRead,
            '.indexOn': ['projectId'],
            $doc: {
              '.write': `(${isMaster} || (auth != null && ${role} == 'editor' && !data.exists()))`,
              '.validate': "newData.hasChildren(['type', 'number', 'by']) && newData.child('type').isString() && newData.child('number').isString() && newData.child('by').child('uid').val() == auth.uid",
            },
          },
          procurement: {
            ...memberRead,
            $id: {
              '.write': canEdit(),
              $mat: {
                info: {
                  '.write': canReport,
                  '.validate': "newData.hasChildren(['name', 'unit']) && newData.child('name').isString() && newData.child('unit').isString()",
                },
                quotes: {
                  $q: {
                    '.validate': "newData.hasChildren(['supplier', 'price']) && newData.child('supplier').isString() && newData.child('price').isNumber() && newData.child('price').val() >= 0",
                  },
                },
                orders: {
                  $o: {
                    '.validate': "newData.hasChildren(['qty', 'price', 'date']) && newData.child('qty').isNumber() && newData.child('qty').val() > 0 && newData.child('price').isNumber() && newData.child('price').val() >= 0 && newData.child('date').isString() && newData.child('date').val().length == 10",
                  },
                },
                receipts: {
                  $r: {
                    // Tim Lapangan mencatat penerimaan miliknya sendiri; Editor/Master lewat izin $id.
                    '.write': `${canReport} && ${ownReport}`,
                    '.validate': "newData.hasChildren(['qty', 'date', 'by']) && newData.child('qty').isNumber() && newData.child('qty').val() > 0 && newData.child('date').isString() && newData.child('date').val().length == 10",
                  },
                },
                chosen: { '.validate': 'newData.isString()' },
              },
            },
          },
          itemHistory: {
            ...memberRead,
            $id: {
              '.indexOn': ['ref'],
              // Seluruh riwayat sebuah DRAF (atau proyek yang sudah tidak ada) boleh dibuang Editor-nya,
              // mis. saat draf dilebur ke proyek tersimpan.
              '.write': `${canEdit()} && !newData.exists() && (!${W}.child('projects').child($id).exists() || ${W}.child('projects').child($id).child('status').val() == 'draft')`,
              $entry: {
                '.write': `${canEdit()} && (((!data.exists() || data.child('by').child('uid').val() == auth.uid) && (!newData.exists() || newData.child('by').child('uid').val() == auth.uid)) || (!newData.exists() && data.child('at').val() < now - ${ITEM_HISTORY_RETENTION_MS}))`,
                '.validate': "newData.hasChildren(['at', 'by', 'ref', 'op']) && newData.child('at').isNumber() && newData.child('at').val() <= now && newData.child('ref').isString() && newData.child('ref').val().length <= 300 && (!newData.child('snapshot').exists() || (newData.child('snapshot').isString() && newData.child('snapshot').val().length <= 200000))",
              },
            },
          },
          revisionData: { ...memberRead, ...editable },
          tombstones: { ...memberRead, ...editable },
          // Editor hanya boleh MENAMBAH entri sampah (saat membuang draf); memulihkan & menghapus
          // permanen tetap hak Master.
          trash: { $id: { '.write': `${canEdit()} && !data.exists() && newData.exists()` } },
          trashData: { $id: { '.write': `${canEdit()} && !data.exists() && newData.exists()` } },

          projectAccess: {
            ...memberRead,
            $id: {
              $uid: { '.validate': roleIn(PROJECT_ROLES) },
            },
          },

          presence: {
            ...memberRead,
            $sid: {
              '.write': `${isMember} && (!data.exists() || data.child('uid').val() == auth.uid) && (!newData.exists() || newData.child('uid').val() == auth.uid)`,
            },
          },
          activity: {
            ...memberRead,
            $id: {
              '.write': `${isMember} && newData.exists() && newData.child('by').child('uid').val() == auth.uid && (!data.exists() || data.child('by').child('uid').val() == auth.uid)`,
            },
          },

          members: {
            ...memberRead,
            $uid: {
              '.read': 'auth != null && auth.uid == $uid',
              // Pemilik mengangkat dirinya sendiri menjadi Master pertama.
              '.write': `auth != null && auth.uid == $uid && ${verified} && auth.token.email.toLowerCase() == ${quote(ownerEmail.toLowerCase())} && newData.child('role').val() == 'master'`,
              '.validate': `newData.hasChildren(['role']) && ${roleIn([...WORKSPACE_ROLES, 'client'], "newData.child('role').val()")}`,
            },
          },
          requests: {
            $uid: {
              '.read': 'auth != null && auth.uid == $uid',
              '.write': `auth != null && auth.uid == $uid && (!newData.exists() || ${verified})`,
              '.validate': `newData.hasChildren(['email', 'name', 'at']) && ${ownEmail} && newData.child('at').val() == now && newData.child('name').isString() && newData.child('name').val().length <= 60`,
            },
          },
        },
      },
      // Data versi 2: cadangan beku, hanya terbaca Master workspace yang sama.
      sr_studio_library: {
        $ws: {
          '.read': "auth != null && root.child('sr_studio_v3').child($ws).child('members').child(auth.uid).child('role').val() == 'master'",
          '.write': false,
        },
      },
    },
  };
}

export const rulesJson = (options) => `${JSON.stringify(buildRules(options), null, 2)}\n`;
