# Personal Trainer — Strava Coach

Aplikasi web & smartphone (PWA) simpel yang terhubung ke akun Strava Anda untuk memantau progress mingguan, rekomendasi latihan berikutnya, dan riwayat aktivitas.

## Cara Menjalankan

1. Salin `.env.example` menjadi `.env`:
   ```powershell
   Copy-Item .env.example .env
   ```
2. Isi `STRAVA_CLIENT_ID` dan `STRAVA_CLIENT_SECRET` di `.env` (dari https://www.strava.com/settings/api).
3. Jalankan server:
   ```powershell
   npm start
   ```
4. Buka di browser PC: `http://localhost:3000`
5. Buka di **smartphone** (Wi-Fi yang sama): gunakan alamat IP LAN yang tercetak di terminal (misalnya `http://192.168.1.10:3000`), lalu pilih **Add to Home Screen** di browser HP untuk menginstal sebagai aplikasi.

> **Catatan OAuth dari Smartphone:** Jika Anda ingin login Strava langsung dari browser HP, pastikan **Authorization Callback Domain** di Strava API Settings sesuai dengan host/domain yang Anda pakai, atau login terlebih dahulu dari `http://localhost:3000` di PC (token akan tersimpan di `data/tokens.json` dan otomatis dipakai juga saat dibuka dari HP).
