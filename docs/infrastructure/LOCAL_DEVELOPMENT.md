# Panduan Infrastruktur Pengembangan Lokal Knowvia
## *A pathway to knowledge*

Dokumen ini menjelaskan tata cara instalasi, konfigurasi, pengoperasian, verifikasi, serta pemulihan (*troubleshooting*) infrastruktur lokal proyek **Knowvia** pada `D:\Website\knowvia` sesuai [TECHNICAL_IMPLEMENTATION_PLAN_v1.1.2.md](../architecture/TECHNICAL_IMPLEMENTATION_PLAN_v1.1.2.md).

---

## 1. Arsitektur Infrastruktur Lokal

Infrastruktur lokal dijalankan dengan **Docker Compose** (`docker-compose.yml`) pada satu bridge network internal (`knowvia_local`) dan seluruh port hanya diikat ke `127.0.0.1` (localhost):

| Service | Image | Container Name | Port Host (`127.0.0.1`) | Persistent Volume | Peran |
|---|---|---|---|---|---|
| `postgres` | `pgvector/pgvector:pg16` | `knowvia-postgres` | `5432` | `knowvia_postgres_data` | Database PostgreSQL 16 + ekstensi `vector` (`pgvector`) |
| `redis` | `redis:7-alpine` | `knowvia-redis` | `6379` | `knowvia_redis_data` | Broker antrean BullMQ (`appendonly yes`, `noeviction`), cache, rate limiter |
| `minio` | `minio/minio:latest` | `knowvia-minio` | `9000` (API), `9001` (Console) | `knowvia_minio_data` | Object storage lokal kompatibel S3 |
| `minio-init` | `minio/mc:latest` | `knowvia-minio-init` | — | — | Inisialisasi idempoten bucket `knowvia-uploads` (privat) & `knowvia-media` (public-read) lalu exit |

---

## 2. Prasyarat Sistem

- **Node.js `24.x`** dan **`pnpm 12.x`** (`packageManager: pnpm@12.18.0`).
- **Docker Desktop for Windows** (dengan engine WSL 2 atau Hyper-V aktif) yang menyediakan `docker` CLI dan plugin `docker compose` (v2).
- Port lokal bebas: `5432`, `6379`, `9000`, `9001`.

---

## 3. Setup Docker Desktop di Windows

1. Unduh dan instal **Docker Desktop for Windows** dari situs resmi Docker (`https://www.docker.com/products/docker-desktop/`).
2. Pastikan fitur **WSL 2** aktif (jalankan `wsl --status` di PowerShell bila diperlukan) dan centang *Use the WSL 2 based engine* pada **Settings -> General** di Docker Desktop.
3. Jalankan aplikasi **Docker Desktop** hingga status menunjukkan *Engine running*.
4. Verifikasi dari PowerShell:
   ```powershell
   docker --version
   docker compose version
   docker info
   ```

---

## 4. Konfigurasi Environment (`.env`)

1. Salin berkas templat ke `.env` pada root proyek `D:\Website\knowvia`:
   ```powershell
   Copy-Item .env.example .env
   ```
2. Periksa variabel pada `.env`:
   - Semua kredensial bawaan di `.env.example` **khusus untuk pengembangan lokal saja** (*local development only*).
   - Jangan pernah menimpa `.env` yang sudah berisi kunci produksi/staging, dan jangan pernah melakukan `git add .env` (sudah diblokir di `.gitignore`).
   - Variabel server seperti `DATABASE_URL`, `REDIS_URL`, `S3_SECRET_ACCESS_KEY`, dan `AUTH_SECRET` divalidasi oleh `src/config/env.ts` melalui `getServerEnv()` dan terisolasi dari bundle browser.

---

## 5. Menyalakan Infrastruktur

Gunakan salah satu perintah berikut dari direktori `D:\Website\knowvia`:

```powershell
# Opsi 1: via script pnpm
pnpm infra:up

# Opsi 2: langsung via Docker Compose
docker compose up -d
```

Layanan `minio-init` otomatis menunggu `minio` berstatus `healthy`, membuat bucket, lalu keluar dengan status `Exited (0)`. Cek kondisi seluruh container:

```powershell
pnpm infra:ps
# atau: docker compose ps
```

Pastikan `knowvia-postgres`, `knowvia-redis`, dan `knowvia-minio` berstatus `Up (healthy)`.

---

## 6. Menghentikan Infrastruktur

Menghentikan dan menghapus container sementara **tanpa menghapus data volume**:

```powershell
pnpm infra:down
# atau: docker compose down
```

---

## 7. Memulai Ulang Service (*Restart*)

```powershell
# Restart semua service aktif
docker compose restart

# Restart satu service spesifik (misal redis atau postgres)
docker compose restart postgres
```

Jika Anda ingin menjalankan ulang inisialisasi bucket MinIO (`minio-init`):

```powershell
docker compose up -d minio-init
```

---

## 8. Melihat Log

```powershell
# Mengikuti log semua service (100 baris terakhir)
pnpm infra:logs

# Log service tertentu
docker compose logs -f postgres
docker compose logs -f redis
docker compose logs -f minio
docker compose logs minio-init
```

---

## 9. Mengakses & Memverifikasi PostgreSQL + `pgvector`

Masuk ke shell `psql` langsung di dalam container `knowvia-postgres`:

```powershell
docker compose exec postgres psql -U knowvia -d knowvia
```

Verifikasi cepat ekstensi `pgvector` tanpa masuk mode interaktif:

```powershell
docker compose exec postgres psql -U knowvia -d knowvia -c "SELECT version();"
docker compose exec postgres psql -U knowvia -d knowvia -c "SELECT extname, extversion FROM pg_extension WHERE extname = 'vector';"
```

Output yang diharapkan harus menampilkan baris `vector`. Jika volume pernah dibuat sebelumnya tanpa script init, aktifkan secara aman lewat:

```powershell
docker compose exec postgres psql -U knowvia -d knowvia -c "CREATE EXTENSION IF NOT EXISTS vector;"
```

---

## 10. Mengakses & Memverifikasi Redis

```powershell
# Tes konektivitas
docker compose exec redis redis-cli PING

# Cek kebijakan eviction BullMQ (harus: noeviction)
docker compose exec redis redis-cli CONFIG GET maxmemory-policy

# Masuk ke Redis CLI interaktif
docker compose exec redis redis-cli
```

---

## 11. Mengakses MinIO Console & CLI

- **MinIO Console (UI Web):** Buka `http://127.0.0.1:9001`
  - **Username:** nilai `S3_ACCESS_KEY_ID` di `.env` (default dev: `knowvia_minio_dev`)
  - **Password:** nilai `S3_SECRET_ACCESS_KEY` di `.env` (default dev: `knowvia_minio_dev_secret`)
- **MinIO S3 API Endpoint:** `http://127.0.0.1:9000` (`S3_FORCE_PATH_STYLE=true`)
- **Verifikasi bucket via `mc`:**
  ```powershell
  docker compose run --rm --entrypoint /bin/sh minio-init -c "mc alias set knowvia-local http://minio:9000 $env:S3_ACCESS_KEY_ID $env:S3_SECRET_ACCESS_KEY; mc ls knowvia-local"
  ```
  *(Di dalam PowerShell, isi nilai kredensial sesuai `.env` atau jalankan `docker compose logs minio-init`.)*

---

## 12. Konfigurasi Bucket & Kebijakan Akses

Pemisahan bucket mengikuti arsitektur keamanan Knowvia:

| Bucket | Variabel `.env` | Kebijakan Akses (`mc anonymous`) | Isi & Aturan Keamanan |
|---|---|---|---|
| `knowvia-uploads` | `S3_BUCKET_UPLOADS` | `none` (**Privat Penuh**) | PDF penelitian unggahan pengguna/Open Access. **Dilarang keras** dibuka publik; akses nantinya hanya lewat signed URL berotorisasi. |
| `knowvia-media` | `S3_BUCKET_MEDIA` | `download` (**Public Read-Only**) | Gambar editorial, cover Deep Dive, dan aset media publik tanpa izin tulis/listing anonim. |

---

## 13. Perilaku Persistent Volume

Data lokal disimpan pada tiga *named volume* terkelola Docker:
- `knowvia_postgres_data` -> `/var/lib/postgresql/data`
- `knowvia_redis_data` -> `/data` (dengan AOF `--appendonly yes`)
- `knowvia_minio_data` -> `/data`

Saat menjalankan `docker compose down` atau `docker compose restart`, seluruh data database, antrean Redis, dan file/bucket MinIO **tetap tersimpan**. Catatan penting PostgreSQL: direktori `/docker-entrypoint-initdb.d` (`docker/postgres/init/01-extensions.sql`) hanya dieksekusi oleh PostgreSQL saat `knowvia_postgres_data` masih kosong pada inisialisasi perdana.

---

## 14. Troubleshooting Masalah Umum

1. **`docker` tidak dikenali / daemon tidak berjalan (`Cannot connect to the Docker daemon`):**
   - Pastikan Docker Desktop sudah terpasang, dijalankan, dan status di system tray bertuliskan *Docker Desktop is running*.
   - Tutup dan buka ulang terminal PowerShell setelah instalasi agar `PATH` diperbarui.
2. **Bentrok Port (`5432`, `6379`, `9000`, atau `9001` sudah dipakai):**
   - Cek proses pemakai port di PowerShell:
     ```powershell
     Get-NetTCPConnection -LocalPort 5432,6379,9000,9001 -State Listen -ErrorAction SilentlyContinue
     ```
   - Hentikan layanan PostgreSQL/Redis lokal lain, atau ubah sementara `POSTGRES_PORT` / `REDIS_PORT` / `MINIO_API_PORT` / `MINIO_CONSOLE_PORT` di `.env` (jangan lupa menyelaraskan `DATABASE_URL` / `REDIS_URL` / `S3_ENDPOINT`).
3. **Healthcheck MinIO gagal atau `minio-init` gagal terhubung:**
   - Cek `docker compose logs minio` dan `docker compose logs minio-init`. Pastikan `S3_SECRET_ACCESS_KEY` minimal **8 karakter** (syarat resmi MinIO root password).
4. **Error validasi Zod di `src/config/env.ts`:**
   - Pastikan `.env` memiliki `AUTH_SECRET` minimal 32 karakter, `AI_EMBEDDING_DIM=1536`, serta `S3_BUCKET_UPLOADS` dan `S3_BUCKET_MEDIA` tidak bernilai sama.

---

## 15. Mereset Infrastruktur Lokal Secara Aman

Jangan pernah menghapus volume produksi atau data pengguna secara sembarangan. Bila Anda memang sengaja ingin mengulang lingkungan pengembangan lokal dari awal yang bersih:

```powershell
# 1. Hentikan seluruh container
docker compose down

# 2. Hapus hanya volume proyek Knowvia (PERINGATAN: menghapus seluruh data lokal Postgres, Redis, dan MinIO!)
docker compose down -v

# 3. Nyalakan ulang dari nol (otomatis menjalankan 01-extensions.sql & minio-init)
docker compose up -d
```
