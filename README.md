# RAKSAKA

**Rangkaian Kertas Kerja Anggaran Otomatis**

Aplikasi penggabung dan perapih file RKA Rincian Belanja satuan (`.xlsx`) menjadi satu workbook terstruktur berisi sheet `MENU` dan seluruh sheet Sub Kegiatan yang terurut otomatis berdasarkan kode dokumen. Dikembangkan untuk mendukung kebutuhan penyusunan Kertas Kerja Anggaran **Penetapan** (7 kolom) dan **Perubahan** (13 kolom) lintas tahun anggaran pada BKPSDM Kota Pekalongan.

## Fitur Utama

- **Deteksi Otomatis Periode & Tahun:** Mendukung format **Penetapan** (header Pastel Sky, 7 kolom data) maupun **Perubahan** (header Pastel Rose / Pastel Sage, 13 kolom data) untuk tahun anggaran apa pun.
- **Penomoran & Pengurutan Otomatis:** Mengurutkan file sumber berdasarkan Kode Sub Kegiatan di dalam dokumen (`01.`, `02.`, dst.) dan menghasilkan nama tab valid (maksimal 31 karakter).
- **Navigasi Hyperlink Lengkap:** Kolom `Link Sheet` pada sheet `MENU` dan tombol `Menu Halaman` pada sel `B1` tiap sheet menggunakan atribut hyperlink eksplisit yang tampil bersih di Excel maupun Google Sheets.
- **Tata Letak Rapi & Konsisten:** Margin kolom `A`, font `Lexend`, border hitam (`#FF000000`), pembekuan baris (`freeze_panes`), lebar kolom angka yang disesuaikan, dan penghapusan blok tanda tangan akhir agar ringkas.
- **Dua Mode Pemakaian:**
  1. **Versi Online (GitHub Pages + Pyodide):** Berjalan langsung di browser tanpa server; data file `.xlsx` diproses lokal di browser pengguna.
  2. **Versi Lokal Desktop:** Mendukung pemilihan folder langsung di komputer, penyimpanan otomatis ke folder `output/`, riwayat lokal, serta ekspor langsung ke folder Google Drive sebagai Google Spreadsheet.

## Struktur Proyek

- `Jalankan Aplikasi RKA.bat`: peluncur cepat versi desktop lokal di Windows.
- `src/`: kode utama server lokal (`app.py`, `rka_processor.py`, `gdrive_bridge.py`, dan `web/`).
- `docs/`: aplikasi statis GitHub Pages (`index.html`, `styles.css`, `app.js`, `pyodide_worker.js`, `rka_processor.py`).
- `.github/workflows/pages.yml`: workflow otomatis deploy folder `docs/` ke GitHub Pages.
- `output/`: direktori otomatis untuk menyimpan file hasil gabungan versi desktop (diabaikan di Git).

## Menjalankan Versi Desktop Lokal

1. Pastikan Python 3.11+ terpasang, lalu instal dependensi:
   ```bash
   pip install -r requirements.txt
   ```
2. Klik ganda `Jalankan Aplikasi RKA.bat` atau jalankan:
   ```bash
   python src/app.py
   ```

## Mengaktifkan Versi Online (GitHub Pages)

Setelah repository ini di-push ke GitHub:

1. Buka **Settings > Pages** pada repository GitHub.
2. Pada **Build and deployment > Source**, pilih **GitHub Actions**.
3. Workflow `Deploy RAKSAKA GitHub Pages` akan mempublikasikan folder `docs/` secara otomatis ke `https://dsyarif.github.io/raksaka/`.
