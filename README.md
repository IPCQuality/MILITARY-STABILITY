<div align="center">

<img src="./docs/banner.jpg" alt="Quality One" width="100%" />

# QUALITY ONE

**Portal Operasional Shift Produksi — *Military & Stability* · *Press-Test***

![React 19](https://img.shields.io/badge/React-19-149ECA?style=flat-square&logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind-v4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)
![PWA](https://img.shields.io/badge/PWA-Ready-0F766E?style=flat-square&logo=pwa&logoColor=white)
![Excel](https://img.shields.io/badge/Export-.xlsx-1D6F42?style=flat-square&logo=microsoftexcel&logoColor=white)

</div>

---

## Fitur Utama

| Modul | Ringkasan |
| :--- | :--- |
| **Military & Stability** | Pantau status mesin lintas shift (*OH → Perbaikan → Military → Stability*) dengan *carry-over* otomatis hingga **OK**. |
| **Press-Test** | Catat hasil uji tekan per mesin, turunan, status bocor, detail line/nozzle, serta lampiran foto. |
| **Backup & Ekspor** | Unduh rekap Excel (`.xlsx`) rapi & berwarna kapan saja dengan pencatatan riwayat backup bulanan. |
| **Offline & PWA** | Bisa diinstal di HP/desktop, mode terang & gelap, plus antrean sinkronisasi saat koneksi terputus. |

---

## Alur Kerja

```mermaid
flowchart LR
    A[OH] --> B[Perbaikan] --> C[Military] -->|"OK 0%"| D[Stability] -->|"OK"| E([Siap Produksi])
    C -.->|Bocor| B
    D -.->|Bocor| B
```

---

## Hak Akses

| Peran | Akses Laporan | Master Data | Admin Panel |
| :--- | :---: | :---: | :---: |
| **Tamu** | Baca saja | — | — |
| **Operator** | Press-Test | — | — |
| **Pengawas** | Shift berjalan & milik sendiri | — | — |
| **Supervisor** | Bebas lintas shift & tanggal | ✅ | — |
| **Admin** | Bebas lintas shift & tanggal | ✅ | ✅ |

---

## Jalankan Lokal

```bash
npm install   # pasang dependensi
npm run dev   # jalankan di port 3000
npm run lint  # cek tipe TypeScript
npm run build # build produksi
```

<div align="center">

<sub>Dibangun dengan React 19, TypeScript, Vite, Tailwind CSS v4, dan Firebase.</sub>

</div>
