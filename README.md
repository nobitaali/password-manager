# Local Password Vault — Chrome Extension

> ⚠️ **DISCLAIMER:** Personal / educational project. **NOT security-audited.** Untuk credential serius (bank, kerja, dll.) gunakan password manager profesional seperti [1Password](https://1password.com) atau [Bitwarden](https://bitwarden.com). Penulis tidak bertanggung jawab atas kehilangan data atau kebocoran.

Password manager lokal (offline) untuk Chrome. Vault dienkripsi AES-GCM dengan kunci diturunkan dari **master password** via PBKDF2-SHA256 (250.000 iterasi). Tidak ada cloud sync. Tidak ada tracking. Data hanya di `chrome.storage.local` di laptop Anda.

License: [MIT](LICENSE)

## Fitur

- Add / Edit / Delete entry (URL, title, username, password, notes)
- Daftar entry otomatis ter-filter berdasarkan URL tab aktif (match diberi border biru)
- Search box (cari di title & URL)
- Copy username / password ke clipboard, auto-clear setelah 30 detik
- Password generator (default 20 karakter, semua kelas karakter)
- Auto-fill ke form login di tab aktif
- Auto-lock setelah 5 menit idle, atau klik tombol **Lock**

## Install

1. Buka `chrome://extensions/`.
2. Aktifkan **Developer mode** (toggle kanan atas).
3. Klik **Load unpacked** → pilih folder `~/Documents/chrome-password-manager`.
4. Pin icon vault ke toolbar Chrome agar gampang diakses.

## First Run

1. Klik icon extension → muncul form **Create vault**.
2. Set master password (minimal 8 karakter — pakai yang panjang & unik, ini satu-satunya yang harus diingat).
3. **PENTING:** Kalau master password lupa, vault tidak bisa di-recover. Hash master password tidak disimpan di mana pun, hanya verifier ciphertext.

## Cara Pakai

- **Add:** klik **+ Add** → isi form → Save. Klik **Gen** untuk generate password kuat.
- **Copy:** klik **Copy user** / **Copy pwd** di entry → paste ke form login. Clipboard akan dibersihkan 30 detik kemudian (best-effort).
- **Autofill:** buka halaman login → klik icon extension → klik **Autofill** di entry yang sesuai.
- **Edit / Delete:** klik **Edit** di entry → ubah/Save, atau klik **Delete**.
- **Lock:** klik **Lock** di header, atau biarkan 5 menit tanpa aktivitas.

## Verifikasi Enkripsi Storage

Untuk memastikan data benar-benar terenkripsi di raw storage:

1. Klik kanan icon extension → **Inspect popup**.
2. Tab **Application** → **Storage** → **Extension Storage** → **Local**.
3. Lihat key `vault_entries`:
   - Field `secret.iv` dan `secret.ct` harus berupa base64 acak.
   - Tidak ada plaintext `username` atau `password` di mana pun.
4. Key `vault_meta` berisi `salt` (plaintext, by design) dan `verifier` (ciphertext).

## Arsitektur

```
manifest.json              # MV3 config
src/
├── crypto.js              # PBKDF2 + AES-GCM (Web Crypto)
├── storage.js             # chrome.storage.local wrapper (encrypt on write)
├── background.js          # Service worker: state kunci di-memory + idle lock
├── popup/                 # UI extension
│   ├── popup.html
│   ├── popup.css
│   └── popup.js
└── content/
    └── autofill.js        # Injected ke tab aktif untuk isi form
icons/                     # 16/48/128 px
```

## Catatan Keamanan

- Ini bukan pengganti password manager profesional (1Password, Bitwarden). Tidak ada audit eksternal, sync, atau hardware key support.
- Kunci dipegang di memory service worker saat unlocked. Malware dengan akses memory bisa mencurinya — auto-lock 5 menit memitigasi sebagian.
- Tidak ada export/import vault di MVP. Cadangkan secara manual dengan menyalin isi `chrome.storage.local` (sudah terenkripsi) jika perlu.

## Backup & Pindah Device via `vault.txt`

Karena `chrome.storage.local` ikut hilang kalau Chrome di-reset / device baru, vault juga bisa disimpan sebagai file terenkripsi `vault.txt` di folder extension.

### Export (backup)

1. Buka popup → klik **Export**.
2. Browser akan men-download `vault.txt` (isinya JSON dengan ciphertext base64 — aman untuk di-commit).
3. Pindahkan file ke folder root extension: `~/Documents/chrome-password-manager/vault.txt`.
4. Commit & push ke GitHub:
   ```bash
   cd ~/Documents/chrome-password-manager
   git add vault.txt
   git commit -m "backup vault"
   git push
   ```
5. Lakukan tiap hari (atau setiap habis tambah/ubah entry).

### Restore di Device Baru

1. Clone repo Anda dari GitHub ke lokasi mana saja, misal:
   ```bash
   git clone https://github.com/nobitaali/password-manager ~/Documents/chrome-password-manager
   ```
2. `chrome://extensions/` → Developer mode → **Load unpacked** → pilih folder hasil clone.
3. Klik icon extension → popup otomatis mendeteksi `vault.txt` dan menampilkan view **Restore from vault.txt**.
4. Masukkan master password yang sama → semua entry kembali.

### Format `vault.txt`

```json
{
  "version": 1,
  "exportedAt": 1717689600000,
  "salt": "base64...",
  "verifier": { "iv": "base64...", "ct": "base64..." },
  "blob":     { "iv": "base64...", "ct": "base64..." }
}
```

- `salt` plaintext (by design, dipakai untuk derive key — tidak rahasia).
- `verifier` & `blob` adalah AES-GCM ciphertext.
- `blob` berisi seluruh entry termasuk URL, jadi **tidak ada metadata yang bocor** di file.

### Catatan Penting

- **JANGAN commit `vault.txt` dengan master password lemah.** Walaupun PBKDF2 250k iterasi sudah berat, password lemah (< 12 char) tetap bisa di-brute force kalau file public.
- Repo idealnya **private**.
- Setiap kali Anda Export, file lama (di Downloads / folder) tertimpa — pastikan workflow Anda tidak overwrite vault.txt yang lebih baru dengan yang lama.
- Storage `chrome.storage.local` tetap adalah working copy aktif. `vault.txt` adalah snapshot. Klik **Export** untuk sinkronkan snapshot dengan working copy.

## Roadmap Post-MVP

- Auto-export pada lock / interval
- Biometric unlock via WebAuthn
- Cek password compromised via HIBP (k-anonymity)
- TOTP 2FA storage
- Import dari Chrome / CSV
