<div align="center">

<img src="./docs/banner.jpg" alt="MILITARY & STABILITY Banner" width="100%" />

# MILITARY & STABILITY

**Aplikasi Web & PWA Pencatatan Serah Terima Shift Produksi (*Shift 1, Shift 2, Shift 3*)**

[![React 19](https://img.shields.io/badge/React-19-149ECA?style=for-the-badge&logo=react&logoColor=white)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-Ready-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-v4-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![PWA Ready](https://img.shields.io/badge/PWA-Installable-0F766E?style=for-the-badge&logo=pwa&logoColor=white)](#pwa--tampilan-adaptif)
[![Excel Export](https://img.shields.io/badge/Excel-.xlsx_Export-1D6F42?style=for-the-badge&logo=microsoftexcel&logoColor=white)](#ekspor-excel-xlsx)

</div>

---

## Tentang Aplikasi

**MILITARY & STABILITY** membantu tim produksi memantau status mesin lintas shift secara real-time, mulai dari status standby (**OH**), proses **Perbaikan**, uji sampel **Military**, hingga uji **Stability** sebelum mesin dinyatakan siap produksi (**OK**).

Aplikasi ini dirancang ringan, responsif di HP maupun desktop, dapat diinstal layaknya aplikasi Android (**PWA**), dan mendukung ekspor laporan Excel (`.xlsx`) terformat.

---

## Alur Kerja SOP 4 Tahap

```mermaid
flowchart LR
    A["1. OH<br/><small>Standby / Belum Perbaikan<br/>(Varian Opsional)</small>"] --> B["2. Perbaikan<br/><small>Setting & Hitung Durasi Shift<br/>(Varian Opsional)</small>"]
    B --> C["3. Military<br/><small>Ambil Palet & Cek Kebocoran<br/>(Varian Wajib *)</small>"]
    C -->|"OK 0%"| D["4. Stability<br/><small>Uji 4 Jam / 8 Jam<br/>(Varian Otomatis & Bisa Diubah)</small>"]
    C -->|"Gagal / Bocor"| B
    D -->|"Gagal / Bocor"| B
    D -->|"8 Jam OK (0%)"| E(["Selesai / Siap Produksi"])

    style A fill:#1E293B,stroke:#475569,color:#F8FAFC
    style B fill:#0F766E,stroke:#14B8A6,color:#FFFFFF
    style C fill:#0369A1,stroke:#38BDF8,color:#FFFFFF
    style D fill:#047857,stroke:#34D399,color:#FFFFFF
    style E fill:#166534,stroke:#22C55E,color:#FFFFFF
```

---

## Fitur Lengkap

### 1. Beranda Shift Berjalan (*Carry-Over* Otomatis)
- **4 Kategori Utama**: `OVERHAUL`, `STABILITY TINGGI`, `CASE PERBAIKAN PART`, dan `COMMISSIONING / TRIAL / CHANGE OVER`.
- **Carry-Over Lintas Hari**: Kasus yang belum ditandai **Selesai (OK)** otomatis terus muncul ke shift dan hari berikutnya.
- **Hitungan Durasi Shift Otomatis**: Menghitung total durasi kerja sejak perbaikan dimulai (otomatis melewati hari Minggu / libur operasional jika tidak ada aktivitas).
- **Isi Cepat & Kronologi**: Ketuk tombol isi cepat langsung dari kartu mesin atau buka modal detail untuk melihat riwayat lengkap per kasus.

### 2. Form Laporan Cerdas (SOP 4 Tahap)
- **Tahap Kerja Terstruktur**:
  - `OH` & `Perbaikan`: Kolom **Varian** bersifat opsional (boleh dikosongkan).
  - `Military`: Kolom **Varian** **wajib diisi (`*`)**, dilengkapi pilihan status *Belum Diuji*, *OK (0%)*, atau *Gagal, bocor* (jumlah box & line/nozzle bocor) serta lokasi palet.
  - `Stability`: Pilihan durasi *4 Jam*, *8 Jam*, atau *4 & 8 Jam* (khusus Overhaul), dan **kolom Varian otomatis mengikuti varian saat Military** namun tetap bisa diubah bila diperlukan.
- **Pencarian Varian (MID / Deskripsi)**: Ketik nomor MID dengan **mode keyboard angka PIN (`123`)** atau cari teks deskripsi (`ABC`) dengan saran cepat ala pencarian YouTube.
- **Salin Tindak Lanjut & Teks Otomatis**: Satu klik tombol **Salin Sebelumnya** untuk melanjutkan rencana shift lalu, serta pembuat keterangan otomatis per tahap.

### 3. Input 1 Hari Full (Import Rekap WhatsApp — Khusus Admin)
- Tempel teks rekap harian langsung dari WhatsApp untuk diurai otomatis menjadi laporan per kategori, mesin, shift, tahap kerja, jumlah bocor, line bocor, hingga lokasi palet.
- Panel tinjauan memisahkan item **Perlu Konfirmasi** dan **Siap Rilis**, lengkap dengan opsi simpan *Ganti Slot Sama*, *Ganti 1 Hari Full*, atau *Tambah Baru Saja*.

### 4. Master Data MID & Varian
- Admin dan Supervisor dapat menambah, memperbarui, mencari, maupun menghapus katalog **MID & Deskripsi Varian** langsung dari menu **Profil** dengan dialog konfirmasi aman.

### 5. Riwayat & Pencarian Hemat Kuota
- Awal dibuka hanya memuat **7 hari terakhir** agar akses cepat dan hemat kuota.
- Dilengkapi pencarian terarah berdasarkan kata kunci (mesin, varian, line bocor, keterangan), rentang tanggal, kategori, mesin, dan tombol muat laporan lebih lama.

### 6. Ekspor Excel (`.xlsx`)
- Mengunduh file **`Data Military & Stability.xlsx`** yang rapi dan berwarna (hijau untuk **OK**, merah untuk **Bocor**).
- Mencakup ringkasan **Total Durasi**, **Total Military**, **Total Stability**, **Total Uji Stability** yang ter-*merge* otomatis per kasus, serta kolom **Varian**, **Bocor/Box**, dan **Line Bocor**.

### 7. PWA & Tampilan Adaptif
- **Installable App (PWA)**: Bisa dipasang langsung ke layar utama Android, iOS, maupun Desktop dari browser atau tombol instalasi di halaman Profil.
- **Tema Terang & Gelap**: Nyaman digunakan untuk tim shift siang maupun shift malam.
- **Pemulihan Cache Otomatis**: Menjaga aplikasi tetap stabil saat ada pembaruan versi di browser mobile.

---

## Hak Akses Pengguna

| Peran | Akses Input & Edit Shift | Kelola Master Data (MID) | Panel Admin & Input 1 Hari Full |
| :--- | :---: | :---: | :---: |
| **Pengawas** | Shift berjalan (+4 jam masa tenggang) & laporan sendiri | — | — |
| **Supervisor** | Bebas lintas tanggal & shift | ✅ | — |
| **Admin** | Bebas lintas tanggal & shift | ✅ | ✅ |

> Pengguna baru dapat mendaftar lewat **Google** atau **Email & Kata Sandi**, lalu menunggu persetujuan **Admin** sebelum dapat mengakses dashboard.

---

## Galeri Tampilan

| Halaman Masuk (Tema Terang) | Halaman Masuk (Tema Gelap) |
| :---: | :---: |
| ![Halaman Masuk Tema Terang](./docs/screenshots/login-light.png) | ![Halaman Masuk Tema Gelap](./docs/screenshots/login-dark.png) |

<details>
<summary>Lihat Tampilan Halaman Registrasi</summary>

<br />

![Halaman Registrasi Akun](./docs/screenshots/register-light.png)

</details>

---

## Cara Pakai Singkat

1. **Masuk / Daftar**: Login dengan Google atau daftar akun baru melalui tab **Registrasi**, lalu tunggu konfirmasi Admin.
2. **Pantau Beranda**: Cek seluruh mesin aktif per kategori; ketuk kartu mesin untuk melihat timeline atau lanjutkan laporan shift berikutnya.
3. **Catat Laporan**: Pilih tahap kerja (`OH`, `Perbaikan`, `Military`, `Stability`), isi detail uji & varian, lalu simpan.
4. **Selesaikan & Ekspor**: Centang **Tandai Selesai (OK)** pada uji Stability akhir yang lulus, lalu unduh rekap kapan saja lewat menu **Ekspor**.

---

## Teknologi & Pengembangan

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, Lucide Icons
- **PWA & Ekspor**: `vite-plugin-pwa`, `xlsx-js-style`
- **Unit Test**: Node.js built-in test runner (`node:test`)

```bash
npm install       # Pasang dependensi
npm run dev       # Jalankan server lokal (port 3000)
npm run lint      # Cek tipe TypeScript
npm run build     # Build produksi
```
