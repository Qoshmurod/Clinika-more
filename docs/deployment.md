# Deployment

## 1. Development (Docker)

```bash
cp .env.example .env
docker compose up -d --build
```

| Servis | URL (default) |
|---|---|
| Frontend | http://localhost:3000 |
| Backend API | http://localhost:4000/api/v1 |
| Swagger | http://localhost:4000/api/docs |
| PostgreSQL | localhost:5433 |
| Redis | localhost:6380 |

Port band bo‘lsa `.env`da o‘zgartiring (`FRONTEND_PORT`, `BACKEND_PORT`, `POSTGRES_HOST_PORT`, `REDIS_HOST_PORT`). Frontend yoki backend porti o‘zgarsa, `CORS_ORIGINS`, `NUXT_PUBLIC_API_BASE` va `NUXT_PUBLIC_WS_URL`ni ham moslang.

Backend konteyneri ishga tushganda:
1. `RUN_MIGRATIONS=true` → `migration:run`
2. `RUN_SEED=true` → idempotent seed (akkauntlar, bo‘limlar, xizmatlar, sozlamalar; `SEED_DEMO_DATA=true` bo‘lsa 60 kunlik demo statistika)

## 2. Production

### 2.1 Tayyorgarlik

```bash
cp .env.example .env.production
```

Majburiy o‘zgartirishlar:

| O‘zgaruvchi | Qiymat |
|---|---|
| `NODE_ENV` | `production` |
| `DATABASE_PASSWORD` | kuchli parol |
| `JWT_SECRET`, `JWT_REFRESH_SECRET` | `openssl rand -hex 48` (har biri alohida) |
| `REDIS_PASSWORD` | kuchli parol |
| `CORS_ORIGINS` | `https://clinic.example.uz` |
| `APP_URL` | `https://api.clinic.example.uz` |
| `NUXT_PUBLIC_API_BASE` | `https://api.clinic.example.uz/api/v1` |
| `NUXT_PUBLIC_WS_URL` | `https://api.clinic.example.uz` |
| `PUBLIC_APP_URL` | frontend'ning ommaviy HTTPS manzili, masalan `https://clinic.example.uz` (shartnoma PDF'idagi QR-kod `<PUBLIC_APP_URL>/verify-contract/<token>` ni ochadi) |
| `SEED_DEMO_DATA` | `false` |
| `SEED_ADMIN_PASSWORD`, `SEED_KIOSK_PASSWORD` | vaqtinchalik parol, kamida 12 belgi (birinchi kirishda almashtirish majburiy). Bo‘sh, loginga teng yoki `admin01`/`panel01` bo‘lsa seed akkaunt yaratmaydi |
| `DATABASE_SSL` (+ `DATABASE_SSL_CA`) | baza boshqa serverda bo‘lsa `true`; sertifikat tekshiriladi, xususiy CA uchun PEM fayl yo‘li. `DATABASE_SSL_REJECT_UNAUTHORIZED=false` tekshiruvni o‘chiradi (faqat ishonchli tarmoqda) |

### 2.2 Ishga tushirish

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml --env-file .env.production up -d --build
```

Prod override: Postgres/Redis host'ga ochilmaydi, backend/frontend portlari faqat `127.0.0.1` ga bog‘lanadi, demo data o‘chirilgan, log rotation va memory limitlar (backend 1 GB: API + bir vaqtda 2 ta yuklanayotgan fayl + bitta jadval o‘qish worker'i, 256 MB heap — hisob `backend/src/common/files/table-reader.ts` da), hamda `deploy/state` (faqat o‘qish) va `deploy/update-request` papkalari backend konteyneriga ulanadi (avto-yangilanish, 3-bo‘lim). Override fayl `!override` / `!reset` ishlatadi, shuning uchun **Docker Compose >= 2.24.4** kerak.

### 2.3 Reverse proxy (Nginx) + HTTPS

```nginx
server {
    listen 443 ssl http2;
    server_name clinic.example.uz;
    ssl_certificate     /etc/letsencrypt/live/clinic.example.uz/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/clinic.example.uz/privkey.pem;
    location / { proxy_pass http://127.0.0.1:3000; proxy_set_header Host $host; }
}

server {
    listen 443 ssl http2;
    server_name api.clinic.example.uz;
    ssl_certificate     /etc/letsencrypt/live/api.clinic.example.uz/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/api.clinic.example.uz/privkey.pem;
    client_max_body_size 32m;

    location /socket.io/ {
        proxy_pass http://127.0.0.1:4000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_read_timeout 3600s;
    }
    location / {
        proxy_pass http://127.0.0.1:4000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

Backend `trust proxy` yoqilgan — login tarixidagi IP `X-Forwarded-For`dan olinadi.

### 2.4 Masshtablash

- Backend stateless (JWT), bir nechta replika ishga tushirish mumkin: `docker compose up -d --scale backend=3` (load balancer orqasida). Socket.IO Redis adapter orqali eventlar barcha replikalarga tarqaladi; load balancer'da sticky session (yoki faqat `websocket` transport) yoqing.
- Navbat raqami generatsiyasi DB darajasida atomik — replikalar soniga bog‘liq emas.
- Telegram bot (`TELEGRAM_BOT_TOKEN`) xabarlarni long polling bilan oladi: bir token bilan faqat bitta jarayon qabul qila oladi. Bir nechta replikada bittasi ishlaydi, qolganlari logga `409` ogohlantirishini yozib, 30 soniyada qayta urinadi; natijani bemorga yuborish (yuklangan replikadan) hammasida ishlaydi. Xodimlar boti (`STAFF_BOT_TOKEN`) uchun ham shunday, unga alohida token kerak.

### 2.4a Telegram bot (tahlil natijalari)

Uchala bot, ularning tokenlari va xodimlar botini ulash: [telegram-bots.md](telegram-bots.md). Quyida bemorlar botini sozlash.

1. Telegram'da [@BotFather](https://t.me/BotFather) → `/newbot` → nomi va `..._bot` bilan tugaydigan username. U bergan tokenni `.env.production`ga yozing:
   ```
   TELEGRAM_BOT_TOKEN=123456789:AA...
   ```
2. Backend'ni qayta ishga tushiring (`docker compose ... up -d backend` yoki avto-yangilanish). Logda `Lab results bot @<username> is running` chiqadi; **Sozlamalar → Telegram bot** bo‘limida ham holati ko‘rinadi.
3. Server `api.telegram.org`ga HTTPS orqali chiqa olishi kifoya — ochiq manzil (webhook) kerak emas. Token noto‘g‘ri bo‘lsa yoki Telegram'ga ulanib bo‘lmasa, faqat bot o‘chadi, qolgan tizim ishlayveradi.
4. **Bo‘limlar** sahifasida natija beradigan bo‘limlarga (laboratoriya, UZI) «Natija beradi» belgisini qo‘ying: shu bo‘lim xizmati bor chekda bot QR-kodi chiqadi, laborant kabinetida «Natija kutayotganlar» ro‘yxati paydo bo‘ladi.
5. **Sozlamalar → Telegram bot**: «Ism-familiya va tug‘ilgan yil bo‘yicha qidiruv» — bemor familiya, ism va tug‘ilgan yilini yozadi, lekin natija faqat klinikada yozilgan telefon raqami bemor Telegram orqali yuborgan raqam bilan bir xil bo‘lsa ochiladi (raqam bo‘lmasa, bot avval raqamni so‘raydi). Qo‘lda yozilgan raqam qabul qilinmaydi. Har bir qidiruv bilan kirish audit logga (`BOT_ACCESS`) yoziladi. O‘chirilsa, faqat «Raqamni yuborish» ishlaydi.

Bot fayllarni Telegram chatiga yuboradi, ya’ni ular Telegram serverlarida ham saqlanadi — shaxsiy ma’lumotlar bo‘yicha talablarni klinika huquqshunosi bilan tekshiring.

### 2.4b Ikki bosqichli kirish

- Yangi muhit o‘zgaruvchisi **shart emas**. Ixtiyoriy `TWO_FACTOR_ENCRYPTION_KEY` (kamida 32 belgi, `openssl rand -hex 32`) ilova kalitlarini shifrlaydi; bo‘sh bo‘lsa, kalit `JWT_REFRESH_SECRET` dan olinadi. Uni keyin ham qo‘shsa bo‘ladi.
- `JWT_REFRESH_SECRET` almashsa (va alohida kalit yozilmagan bo‘lsa), xodimlar ilovani qayta ulashi kerak. Zaxirani boshqa serverda tiklaganda ham shu qiymatlar bir xil bo‘lsin.
- **Server soati to‘g‘ri bo‘lishi shart**: kodlar vaqtga bog‘liq. `timedatectl` da `System clock synchronized: yes` chiqsin, aks holda `sudo timedatectl set-ntp true`.
- Yagona super administrator telefoni va tiklash kodlarini yo‘qotsa, serverda (`C` 2.5-bo‘limda):
  ```bash
  $C exec backend node dist/database/reset-two-factor.js <login>
  ```
  Ilova uziladi va seanslar yopiladi; parol o‘zgarmaydi.

### 2.5 Backup

**Avtomatik zaxira 3.3-bo‘limda** (`deploy/setup-jobs.sh`). Quyida bir martalik qo‘lda nusxa olish.

Production'da `docker compose` buyruqlariga override va env fayl qo‘shiladi (`C` o‘zgaruvchisi, 3.3-bo‘lim):

```bash
C="docker compose -f docker-compose.yml -f docker-compose.prod.yml --env-file .env.production"
# qo‘lda nusxa; POSTGRES_USER / POSTGRES_DB konteynerning o‘z muhitidan olinadi
$C exec -T postgres sh -c 'pg_dump -Fc -U "$POSTGRES_USER" "$POSTGRES_DB"' > backup_$(date +%F).dump
# tiklash (avval backend/frontend to‘xtatiladi)
$C stop backend frontend
$C exec -T postgres sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists' < backup_2026-10-01.dump
$C up -d
```

Avto-yangilanish agenti har yangilanishdan oldin o‘zi `pg_dump` oladi (`deploy/backups`, 3.2-bo‘lim); kunlik zaxira unga qo‘shimcha. Dev'da (`docker compose ...` override'siz) `-U shifoxona` ham ishlaydi.

### 2.6 Migratsiyalar

Prod'da `synchronize` doim o‘chiq. Sxema o‘zgarishi:

```bash
cd backend
npm run migration:generate -- src/database/migrations/AddSomething
npm run build && npm run migration:run
```

Konteyner restart bo‘lganda yangi migratsiyalar avtomatik qo‘llanadi (`RUN_MIGRATIONS=true`).

### 2.7 Tekshiruv ro‘yxati

- [ ] Barcha secret'lar almashtirilgan, `.env.production` git'da emas
- [ ] Server soati sinxron (`timedatectl`), ikki bosqichli kirish shunga bog‘liq
- [ ] HTTPS yoqilgan, `CORS_ORIGINS` faqat prod domen
- [ ] admin01 / panel01 parollari birinchi kirishda almashtirilgan
- [ ] `sudo bash deploy/setup-jobs.sh` ishga tushirilgan, zaxira paroli serverdan tashqarida saqlangan
- [ ] Zaxira serverdan tashqariga chiqyapti (`BACKUP_REMOTE` yoki klinika kompyuteri) va `sudo bash deploy/backup.sh test` o‘tgan
- [ ] Docker Compose >= 2.24.4 (`docker compose version`)
- [ ] `sudo bash deploy/monitor.sh test` Telegram'ga xabar yubordi, `status` da XATO yo‘q
- [ ] Tashqi uptime xizmati `https://<domen>/api/v1/health` ni tekshiradi (server butunlay o‘chsa, faqat u xabar beradi)
- [ ] `PUBLIC_APP_URL` haqiqiy domen — localhost emas; QR-kodni telefonda skanerlab tekshiring
- [ ] Telegram bot kerak bo‘lsa: `TELEGRAM_BOT_TOKEN` yozilgan, Sozlamalarda «ishlayapti», «Natija beradi» bo‘limlari belgilangan
- [ ] Xodimlar boti kerak bo‘lsa: `STAFF_BOT_TOKEN` yozilgan (bemorlar botinikidan boshqa token), Sozlamalarda «ishlayapti»

## 3. Bir buyruqli o‘rnatish va avto-yangilanish (Ubuntu 22.04/24.04)

### 3.1 O‘rnatish

Serverda repozitoriyani klonlang va root sifatida ishga tushiring:

```bash
git clone <repo-url> /opt/clinika && cd /opt/clinika
sudo bash deploy/install.sh                                   # http://SERVER_IP
sudo bash deploy/install.sh clinic.example.uz admin@mail.uz   # https://clinic.example.uz (certbot; domen bilan email majburiy)
```

Skript: Docker + compose plugin (yo‘q bo‘lsa), xotira kam bo‘lsa 2 GB swap, tasodifiy sirlar bilan `.env.production`
(`.env.example`dan; `.env.production` bor bo‘lsa tegilmaydi), `docker compose -f docker-compose.yml -f docker-compose.prod.yml
--env-file .env.production up -d --build`, health kutish, nginx (`deploy/nginx.conf.template`: `/` → `127.0.0.1:<FRONTEND_PORT>`,
`/api/` va `/socket.io/` → `127.0.0.1:<BACKEND_PORT>`; portlar `.env.production` dan, default 3000 / 4000 — health tekshiruvi ham
shu portlarda) va `/etc/cron.d/clinika-auto-update` (har daqiqada `deploy/auto-update.sh auto`; papka yo‘lida bo‘sh joy yoki `%`
bo‘lsa ham ishlaydi).

`.env.production` yo‘q, lekin avvalgi o‘rnatishdan baza (`shifoxona_pgdata` docker volume) qolgan bo‘lsa, skript to‘xtaydi:
yangi fayl yangi `DATABASE_PASSWORD` yaratardi va mavjud baza uni qabul qilmasdi. Eski `.env.production` ni tiklang (yoki
bazani ataylab o‘chiring: `docker volume rm shifoxona_pgdata`).

Oxirida manzil, `admin01` va `panel01` parollari ekranga chiqadi va **faqat** `/root/clinika-admin.txt` (chmod 600) ga
yoziladi. Birinchi kirishda parol almashtiriladi. Demo akkauntlar (`registrar01`, `manager01`, shifokorlar) production'da yaratilmaydi.

Test/qo‘lda o‘rnatish uchun: `SKIP_DOCKER_INSTALL=1`, `SKIP_NGINX=1`, `SKIP_AUTO_UPDATE=1`, `SKIP_JOBS=1`, `SKIP_START=1`, `SKIP_SWAP=1`.
`docker-compose.prod.yml` backend/frontend portlarini faqat `127.0.0.1` ga bog‘laydi (`BACKEND_BIND`/`FRONTEND_BIND` bilan o‘zgaradi).

Repozitoriya papkasiga faqat root/administratorlar yoza olsin (masalan `/opt/clinika`, egasi root): avto-yangilanish agenti undagi skriptlarni root sifatida ishga tushiradi.

**Shaxsiy repozitoriy:** serverda read-only deploy key kerak:

```bash
ssh-keygen -t ed25519 -f /root/.ssh/clinika_deploy -N ''
cat /root/.ssh/clinika_deploy.pub        # GitHub: Repo → Settings → Deploy keys → Add (Allow write access: o‘chiq)
printf 'Host github.com\n  IdentityFile /root/.ssh/clinika_deploy\n  IdentitiesOnly yes\n' >> /root/.ssh/config
ssh-keyscan github.com >> /root/.ssh/known_hosts      # cron interaktiv emas: host kaliti oldindan ma'lum bo‘lsin
git -C /opt/clinika remote set-url origin git@github.com:<org>/<repo>.git && git -C /opt/clinika fetch origin
```

`git remote get-url origin` bo‘lmasa, install.sh ogohlantiradi va agent hech narsa yangilamaydi.

### 3.2 Yangilanish

`deploy/auto-update.sh check|apply|auto`. install.sh uni `/etc/cron.d/clinika-auto-update` orqali har daqiqada root sifatida `auto` rejimida ishga tushiradi; log: `/var/log/clinika-update.log`. Bir vaqtda faqat bitta nusxa ishlaydi (`flock`, `LOCK_FILE`).

**Sozlamalar** (muhit o‘zgaruvchisi, bo‘lmasa `.env.production`, bo‘lmasa default):

| O‘zgaruvchi | Default | Izoh |
|---|---|---|
| `UPDATE_TIME` | `22:00` | kechki yangilanish vaqti `HH:MM`, `TIMEZONE` zonasida (server vaqti emas) |
| `UPDATE_BRANCH` | `main` | agent kuzatadigan branch (`origin/<branch>`) |
| `TIMEZONE` | `Asia/Tashkent` | `UPDATE_TIME` shu zonada o‘qiladi |
| `BACKUPS_KEEP` | `5` | saqlanadigan `pre-update-*.sql.gz` soni |
| `HEALTH_URL`, `HEALTH_TIMEOUT`, `HEALTH_INTERVAL` | `http://127.0.0.1:<BACKEND_PORT>/api/v1/health` (`BACKEND_PORT` `.env.production` dan, default 4000), `300`, `3` | yangi versiya sog‘lomligini kutish (soniya) |
| `COMPOSE_FILES` | `-f docker-compose.yml -f docker-compose.prod.yml --env-file .env.production` | agent ishlatadigan compose buyrug‘i |
| `UPDATE_STATE_DIR`, `UPDATE_REQUEST_DIR` | prod'da `/app/update-state`, `/app/update-request` | backend konteyneridagi yo‘llar (compose o‘zi beradi) |

**Papkalar** (loyiha ildizida):

| Papka | Egasi / ruxsat | Vazifa |
|---|---|---|
| `deploy/state/` | root, 0755; konteynerga **faqat o‘qish** uchun ulanadi | agent e'lon qiladigan `status.env`, `commits.txt`, `last.env` (tizim sahifasi va sariq panel shundan o‘qiydi) |
| `deploy/update-request/` | uid 1000 (backend), 0755 | konteyner yoziladigan **yagona** yo‘l: «Hozir yangilash» bosilganda `request` fayli. Agent uni faqat oddiy fayl, ≤ 120 bayt, symlink emas bo‘lsa o‘qiydi va ishlagach o‘chiradi |
| `deploy/.agent-state/` | root, 0700 | agentning o‘z holati (`status.env`, `commits.txt`, `last.env` asl nusxalari) |
| `deploy/backups/` | root, 0700 | `pre-update-<rev>-<YYYYMMDD-HHMMSS>.sql.gz` zaxiralari va `failed-rev` (xato bilan tugagan versiya) |

**Ish tartibi:**

- har 5 daqiqada `git fetch origin <UPDATE_BRANCH>` va `deploy/state` yangilanadi: `SYSTEM_UPDATE` ruxsatli xodimlarga yangi versiya haqida sariq panel chiqadi;
- yangilanish **«Hozir yangilash»** tugmasi bosilganda (`deploy/update-request/request`) yoki `UPDATE_TIME` da (yangi versiya bo‘lsa) bajariladi; xato bilan tugagan versiya kechki yangilanishda qayta urinilmaydi (`failed-rev`), qo‘lda tugma bilan mumkin;
- tartib: `git merge --ff-only` → `docker compose build backend frontend` (xato bo‘lsa eski kod va eski image'lar qaytadi, konteynerlar tegilmaydi) → `pg_dump` zaxirasi (`--clean --if-exists`, gzip; bo‘sh yoki xato bo‘lsa yangilanish **to‘xtatiladi**, eski versiya ishlayveradi; oxirgi `BACKUPS_KEEP` tasi saqlanadi) → `up -d` → backend health `HEALTH_TIMEOUT` (5 daqiqa) gacha → eski image'larni tozalash;
- **Qaytarish (rollback):** yangi versiya sog‘lom bo‘lmasa agent `git reset --keep <eski-rev>` (kerak bo‘lsa `--hard`) bilan eski kodni qaytaradi, qayta build qiladi, ko‘taradi va sog‘lomligini tekshiradi; natija `last.env`ga yoziladi (tizim sahifasida qizil ogohlantirish). Qaytarish ham bajarilmasa — «qo‘lda aralashuv kerak» yoziladi.
  **Baza avtomatik tiklanmaydi.** Migratsiyalar bitta tranzaksiyada ishlaydi (xato bo‘lsa orqaga qaytadi), shuning uchun odatda baza o‘zgarmagan holda qoladi; zaxira yo‘li va tiklash buyrug‘i logga yoziladi.

**Loglar va holat:**

```bash
tail -f /var/log/clinika-update.log          # agent logi
cat deploy/state/status.env deploy/state/last.env
ls -t deploy/backups/
docker compose -f docker-compose.yml -f docker-compose.prod.yml --env-file .env.production logs -f backend
```

Qo‘lda: `sudo bash deploy/auto-update.sh check` (faqat tekshiradi) yoki `apply` (yangi versiya bo‘lsa darhol o‘rnatadi). API: `GET /system/update` (holat), `POST /system/update` («Hozir yangilash», ruxsat `SYSTEM_UPDATE`).

### 3.3 Zaxira, kuzatuv va tiklash

`install.sh` ularni o‘zi yoqadi. Avval o‘rnatilgan nusxada bir marta:

```bash
cd /opt/clinika
sudo bash deploy/setup-jobs.sh      # zaxira parolini yaratadi va BIR MARTA ko‘rsatadi: serverdan tashqarida saqlang
sudo bash deploy/backup.sh run      # hozir zaxira olish
sudo bash deploy/backup.sh test     # zaxirani alohida bazaga tiklab, qatorlar sonini solishtirish
sudo bash deploy/monitor.sh test    # Telegram'ga sinov xabari
```

Boshqa compose buyrug‘i yoki loyiha nomi bilan o‘rnatilgan nusxa uchun: `sudo COMPOSE_FILES="-p <nom> -f docker-compose.yml -f docker-compose.prod.yml --env-file .env.production" bash deploy/setup-jobs.sh`.

| Ish | Qachon | Nima qiladi |
|---|---|---|
| `backup.sh run` | har kuni `BACKUP_TIME` (02:30) | `deploy/backups/daily-*.sql.gz` (14 kun), har oyning birinchisi `monthly-*` (12 oy); shifrlangan nusxa `deploy/backups-offsite/clinika-*.tar.gpg` |
| `backup.sh test` | haftada bir | oxirgi zaxirani tarmoqsiz vaqtinchalik konteynerga tiklaydi va qatorlar sonini solishtiradi |
| `monitor.sh run` | har 5 daqiqada | API, baza, Redis, sahifa, disk, zaxira yoshi, tashqi nusxa yoshi, HTTPS sertifikati |

Xabarlar `SECURITY_TELEGRAM_BOT_TOKEN` / `SECURITY_TELEGRAM_CHAT_ID` chatiga boradi: muammo ketma-ket ikkinchi tekshiruvda, keyin har 12 soatda, tuzalganda yana bir marta. Hozirgi holat: `sudo bash deploy/monitor.sh status`. Server butunlay o‘chsa, undan xabar kelmaydi: buning uchun tashqi uptime xizmati kerak.

**Serverdan tashqari nusxa** (ikkitadan biri):

- *Klinikadagi Windows kompyuter oladi:* `deploy-tools/clinika-zaxira-olish.ps1` (`-Install` har kuni avtomatik ishga tushiradi). Server kompyuterga kira olmaydi, shuning uchun server buzilsa ham nusxalar qoladi.
- *Server yuboradi:* `.env.production` da `BACKUP_REMOTE=user@host:/papka` (parolsiz ssh kaliti, papka oldindan ochilgan) yoki ulangan boshqa disk `/mnt/disk/clinika`.

Nusxada bemor ma’lumotlari va `.env.production` bor, shuning uchun u AES-256 bilan shifrlanadi. **`BACKUP_PASSPHRASE` yo‘qolsa, nusxa ochilmaydi.** Sayt maqolalari videolari (`websitemedia`) zaxiraga kirmaydi.

**Tashqi nusxani ochish** (yangi serverda parol so‘raladi):

```bash
sudo bash deploy/backup.sh decrypt clinika-XXXX.tar.gpg /root/tiklash
ls /root/tiklash        # database.sql.gz, counts, env.production, revision (shu paytdagi kod)
```

Yangi serverda avval `env.production` ni loyiha ildiziga `.env.production` nomi bilan qo‘ying, `git checkout <revision>`, `$C up -d postgres redis`, so‘ng quyidagi tartib.

**Tiklash.** Zaxira fayllari faqat root o‘qiydi (`deploy/backups`, 0700). Backend/frontend to‘xtatiladi (baza band bo‘lmasligi
uchun), baza o‘chirilib qayta yaratiladi, dump `ON_ERROR_STOP=1` bilan yuklanadi:

```bash
cd /opt/clinika
C="docker compose -f docker-compose.yml -f docker-compose.prod.yml --env-file .env.production"
ls -t deploy/backups/                                   # daily-<vaqt>, monthly-<oy>, pre-update-<rev>-<vaqt> .sql.gz
$C stop backend frontend
$C exec -T postgres sh -c 'dropdb -U "$POSTGRES_USER" "$POSTGRES_DB" && createdb -U "$POSTGRES_USER" "$POSTGRES_DB"'
gunzip -c deploy/backups/pre-update-XXXX.sql.gz | \
  $C exec -T postgres sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
git reset --keep <rev>            # faqat pre-update uchun: zaxira nomidagi <rev> (qisqa commit): zaxira olingan paytdagi kod
$C up -d --build
```

> **Filiallar versiyasi** (`1793004300000-Branches`): eski kod yangi sxemada ishlamaydi. Yangilanishdan keyin orqaga qaytish uchun yuqoridagi kabi zaxirani tiklang. PgBouncer *transaction* rejimida ishlamaydi. Batafsil: [branches.md](branches.md).

### 3.4 Test nusxani namunaviy ma’lumot bilan to‘ldirish

Hisobotlarni sinash uchun **faqat test nusxasida** (60 kunlik o‘ylab topilgan bemorlar, to‘lovlar, navbatlar, ombor kirimi va sarfi, namunalar):

```bash
echo 'DEMO_DATA_ALLOWED=true' >> .env.production    # faqat test serverda!
sudo bash deploy/demo-data.sh                       # sayt nomini yozib tasdiqlaysiz; demo loginlar bir marta chiqadi
```

Buyruq quyidagi hollarda to‘xtaydi: belgi qo‘yilmagan, sayt nomi noto‘g‘ri yozilgan yoki bazada bitta bo‘lsa ham bemor yoki to‘lov bor. Bekor qilish tugmasi yo‘q: to‘ldirilgan nusxa test nusxasi bo‘lib qoladi, haqiqiy ish yangi bo‘sh bazada boshlanadi.

### 3.5 Skriptlarni tekshirish

`bash deploy/test/auto-update.test.sh` — vaqtinchalik git repolar va soxta `docker` bilan agentni sinaydi (haqiqiy Docker'ga tegmaydi).

`bash deploy/test/ops.test.sh` — zaxira, tiklash, kuzatuv va cron skriptlarini vaqtinchalik papkada sinaydi. Haqiqiy Docker (`postgres:16-alpine`) va `python3` kerak; Telegram o‘rnida mahalliy soxta server ishlaydi.
