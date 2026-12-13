/**
 * Sumber tunggal Firebase Realtime Database Security Rules.
 *
 * `database.rules.json` DIHASILKAN dari berkas ini (`npm run rules:build`) dan diuji lewat
 * simulator aturan (`testing/rulesSimulator.js`). Jangan menyunting JSON-nya langsung:
 * uji `rules.test.js` gagal bila JSON tidak sama dengan keluaran `buildRules()`.
 *
 * Model akses (per workspace `sr_studio_v3/<ws>`):
 *   - Belum login / bukan anggota  → tidak bisa membaca maupun menulis apa pun.
 *   - Klien (`members/<uid>/role = 'client'`) → membaca data proyek; menulis hanya presence &
 *     log aktivitas miliknya. Menyunting proyek butuh izin OTP aktif (`grants/<uid>`).
 *   - Klien dengan izin aktif → menyunting proyek, jadwal, kalkulator, revisi; tidak boleh
 *     menghapus proyek tersimpan atau mengosongkan Sampah.
 *   - Master → akses penuh, termasuk mengelola anggota & menerbitkan OTP.
 *   - Pemilik (email terverifikasi = OWNER_EMAIL) boleh mengangkat dirinya menjadi Master
 *     pertama tanpa bantuan siapa pun.
 */

export const GRANT_TTL_MS = 12 * 60 * 60 * 1000;
export const OTP_ATTEMPT_GAP_MS = 3000;
export const OTP_ATTEMPT_WINDOW_MS = 60 * 1000;
export const DEFAULT_OWNER_EMAIL = 'muhrafi118b@gmail.com';

const quote = (text) => `'${String(text).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

export function buildRules({ ownerEmail = DEFAULT_OWNER_EMAIL, grantTtlMs = GRANT_TTL_MS } = {}) {
  const W = "root.child('sr_studio_v3').child($ws)";
  const role = `${W}.child('members').child(auth.uid).child('role').val()`;
  const isMember = `(auth != null && (${role} == 'master' || ${role} == 'client'))`;
  const isMaster = `(auth != null && ${role} == 'master')`;
  const isClient = `(auth != null && ${role} == 'client')`;
  const hasGrant = `(${isClient} && ${W}.child('grants').child(auth.uid).child('expiresAt').val() > now)`;
  const canEdit = `(${isMaster} || ${hasGrant})`;
  const verified = 'auth.token.email_verified == true';
  const ownEmail = 'newData.child(\'email\').val() == auth.token.email';
  // Kunci OTP diberi awalan 'c' agar kode angka tidak diperlakukan RTDB sebagai indeks array.
  const otpKey = (code) => `${W}.child('security').child('otpKeys').child('c' + ${code})`;
  const attempt = `${W}.child('security').child('otpAttempts').child(auth.uid)`;

  const memberRead = { '.read': isMember };
  const editable = { '$id': { '.write': canEdit } };

  return {
    rules: {
      '.read': false,
      '.write': false,
      sr_studio_v3: {
        $ws: {
          // Master: akses penuh (menurun ke semua anak). Anggota lain diberi akses per cabang.
          '.read': isMaster,
          '.write': isMaster,

          meta: memberRead,
          projects: {
            ...memberRead,
            // Klien berizin boleh membuat & menyunting; menghapus hanya draf.
            $id: { '.write': `${canEdit} && (newData.exists() || data.child('status').val() == 'draft')` },
          },
          docs: {
            ...memberRead,
            $id: {
              '.write': `${canEdit} && (newData.exists() || !${W}.child('projects').child($id).exists() || ${W}.child('projects').child($id).child('status').val() == 'draft')`,
            },
          },
          revisions: { ...memberRead, ...editable },
          revisionData: { ...memberRead, ...editable },
          tombstones: { ...memberRead, ...editable },
          // Klien berizin hanya boleh MENAMBAH entri sampah (saat membuang draf); memulihkan &
          // menghapus permanen tetap hak Master.
          trash: { $id: { '.write': `${canEdit} && !data.exists() && newData.exists()` } },
          trashData: { $id: { '.write': `${canEdit} && !data.exists() && newData.exists()` } },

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
              '.validate': "newData.hasChildren(['role']) && (newData.child('role').val() == 'master' || newData.child('role').val() == 'client')",
            },
          },
          requests: {
            $uid: {
              '.read': 'auth != null && auth.uid == $uid',
              '.write': `auth != null && auth.uid == $uid && (!newData.exists() || ${verified})`,
              '.validate': `newData.hasChildren(['email', 'name', 'at']) && ${ownEmail} && newData.child('at').val() == now && newData.child('name').isString() && newData.child('name').val().length <= 60`,
            },
          },

          grants: {
            $uid: {
              '.read': 'auth != null && auth.uid == $uid',
              // Izin tulis diperoleh dengan MENUKAR kode OTP: kode harus sama dengan percobaan
              // terakhir akun ini (dibatasi lajunya), masih berlaku, dan dihapus pada tulisan
              // yang sama (sekali pakai). Klien boleh mencabut izinnya sendiri.
              '.write':
                `auth != null && auth.uid == $uid && (!newData.exists() || (${isClient}` +
                ` && newData.child('code').val() == ${attempt}.child('code').val()` +
                ` && ${attempt}.child('at').val() > now - ${OTP_ATTEMPT_WINDOW_MS}` +
                ` && ${otpKey("newData.child('code').val()")}.child('expiresAt').val() > now` +
                ` && newData.child('otpId').val() == ${otpKey("newData.child('code').val()")}.child('id').val()` +
                ` && !newData.parent().parent().child('security').child('otpKeys').child('c' + newData.child('code').val()).exists()))`,
              '.validate': `newData.hasChildren(['code', 'otpId', 'at', 'expiresAt']) && newData.child('code').isString() && newData.child('at').val() == now && newData.child('expiresAt').isNumber() && newData.child('expiresAt').val() <= now + ${grantTtlMs}`,
            },
          },

          security: {
            otp: {
              ...memberRead,
              // Penanda "kode sudah dipakai" (hanya status untuk UI Master; keamanan ada di otpKeys).
              used: {
                '.write': `${isClient} && !data.exists() && newData.exists() && newData.child('uid').val() == auth.uid && ${W}.child('grants').child(auth.uid).child('otpId').val() == ${W}.child('security').child('otp').child('id').val() && ${W}.child('grants').child(auth.uid).child('at').val() > now - ${OTP_ATTEMPT_WINDOW_MS}`,
              },
            },
            otpKeys: {
              $code: {
                '.write': `auth != null && !newData.exists() && 'c' + newData.parent().parent().parent().child('grants').child(auth.uid).child('code').val() == $code`,
              },
            },
            otpAttempts: {
              $uid: {
                '.read': 'auth != null && auth.uid == $uid',
                '.write': `auth != null && auth.uid == $uid && ${isClient} && newData.exists() && (!data.exists() || data.child('at').val() <= now - ${OTP_ATTEMPT_GAP_MS})`,
                '.validate': "newData.hasChildren(['at', 'code']) && newData.child('at').val() == now && newData.child('code').isString() && newData.child('code').val().length == 6",
              },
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
