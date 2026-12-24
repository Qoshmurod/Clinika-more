# Shifoxona — Tibbiyot markazi boshqaruv tizimi

Shifoxona va tibbiyot markazlari uchun to‘liq boshqaruv tizimi. U kiosk orqali murojaat, registratura, to‘lov, real-time navbat, shifokor kabineti, TV navbat ekrani, hisobotlar va auditni o‘z ichiga oladi.

```
Kiosk → Registrator → To‘lov (Naqd/Karta/O‘tkazma/Shartnoma) → Navbat (A19) → Chek
      → Shifokor "Chaqirish" → TV: "A19 · 204-xona" 🔊 → Visit → COMPLETED → Dashboard
```

**Tezkor start** (faqat Docker kerak):

```bash
git clone https://github.com/Qoshmurod/Clinika-more.git && cd Clinika-more
cp .env.example .env
docker compose up -d --build     # birinchi marta bir necha daqiqa davom etadi
docker compose ps                # 4 ta servis "(healthy)" bo‘lguncha kuting
```

So‘ng http://localhost:3000 ni oching va `admin01` / `admin01` bilan kiring. Batafsil: [6-bo‘lim](#6-docker-orqali-ishga-tushirish), muammolar: [20-bo‘lim](#20-muammolar-va-yechimlar).

---

## 1. Loyiha haqida

Akkaunt turi (`users.role`) xulqni belgilaydi; **nima qila olishi** esa dinamik rollar va 66 ta ruxsat (permission) bilan beriladi:

| Akkaunt turi | Imkoniyatlar |
|---|---|
| **SUPER_ADMIN** | Hamma 66 ruxsat o‘zidan. Faqat u: audit log, rollar yaratish, xodimga ruxsat berish ("boshqalarga bera oladi" belgisi bilan), parol tiklash, kunni qayta ochish, sozlamalar. Super admin boshqalarga ko‘rinmaydi: xodimlar ro‘yxatida yo‘q, uning audit va kirish yozuvlarini faqat o‘zi ko‘radi (boshqa super adminlar ham ko‘rmaydi) |
| **STAFF** | Registrator, kassir, boshqaruvchi… Ruxsatlari **rol** (masalan, "Administrator", "Registrator" yoki o‘zingiz yaratgan rol) + xodimga alohida berilgan ruxsatlardan iborat |
| **DOCTOR** | O‘z kabineti, xonasi, xizmatlari, navbat, chaqirish, ko‘rik (start/complete), skip. Laborant (natija beradigan bo‘lim shifokori) o‘z ko‘riklariga tahlil natijasini yuklaydi. Xohlansa unga ham rol/ruxsat (masalan, hisobot) berish mumkin |
| **KIOSK** | Touchscreen: bo‘lim → xizmatlar → jami summa → ma'lumotlar → yuborish. Ruxsat olmaydi |
| **TV ekran** (`/display`, public) | Chaqirilgan navbat + xona, keyingi navbatlar, ovozli e'lon |

**Imkoniyatlar ro‘yxati:**

- **Filiallar** (`/admin/branches`): har filialning bemorlari, to‘lovlari, navbati va xodimlari alohida (PostgreSQL row-level security); bosh ofis hammasini ko‘radi va solishtiradi. Manzillar O‘zbekistonning 14 hududi, 175 tumani va 31 shahri ro‘yxatidan tanlanadi. Batafsil: [docs/branches.md](docs/branches.md)
- Kiosk murojaati, bemor qidirish/yaratish, registratura (checkout), real-time navbat, shifokor kabineti, TV ekran, hisobotlar, audit, kirish tarixi
- **Dinamik rollar va 66 ruxsat**, xodimga to‘g‘ridan-to‘g‘ri ruxsat va uni boshqalarga berish huquqi (delegatsiya — xodim yoki rol darajasida; delegat o‘z doirasidagi rollarni xodimlarga biriktira oladi), super admin
- **Kunni yopish** (`/admin/day-close`): kassir qatorlarni tasdiqlaydi, Excel yuklaydi; yopilgan kun to‘lovlari o‘zgarmaydi, kunni faqat super admin qayta ochadi
- **To‘lovni tahrirlash va o‘chirish** (sabab bilan, eski qiymat auditda) va yangi to‘lov turi **TRANSFER** (bank o‘tkazmasi)
- **Tashkilot shartnomalari**: fayl va mijozlar ro‘yxati (Excel/Word/CSV), bemor qidiruvida shartnoma belgisi; ro‘yxati bor shartnoma bo‘yicha ro‘yxatda yo‘q bemorga to‘lov o‘tmaydi
- **Kafolat xatlari** va shablonlar (yuklash/yuklab olish)
- **Bemorlarni Excel/CSV'dan ommaviy import** (oldindan ko‘rish `dryRun`, dublikatlar o‘tkazib yuboriladi) va dublikatsiz bemorni o‘chirish
- **Kontakt panel** — har xodim sahifasi tepasida (Telegram, Instagram, telefon, matn; sozlamalardan)
- **Avto-yangilanish**: yangi versiya haqida panel, «Hozir yangilash» yoki kechki avtomatik o‘rnatish, zaxira va qaytarish
- **5 ta interfeys tili:** `uz`, `uz-cyrl`, `ru`, `en`, `tr`
- Bemor paket shartnomalari (PDF, QR tekshiruv)
- **Tahlil natijalari va Telegram bot**: laborant kabinetidagi «Natija kutayotganlar» ro‘yxatidan natijani (PDF yoki rasm) yuklaydi, bemor kartasida «Tahlil natijalari» bo‘limi. Bot (`TELEGRAM_BOT_TOKEN`): bemor chekdagi QR-kod orqali botni ochib, avval «Raqamni yuborish» tugmasi bilan o‘z Telegram raqamini tasdiqlaydi; familiya, ism va tug‘ilgan yil bo‘yicha qidiruv ham bor, lekin natija faqat klinikadagi telefon raqami tasdiqlangan raqam bilan bir xil bo‘lsa ochiladi (yozib yuborilgan raqam qabul qilinmaydi, har bir kirish audit logda). O‘z raqamini yuborgan bemorga yangi natijalar o‘zi keladi. Batafsil: [docs/deployment.md](docs/deployment.md) (2.4a)
- **Uchta Telegram bot**: bemorlar boti, xodimlar boti (navbat, yozilganlar, bugungi hisobot, laboratoriya, reagentlar; ruxsatga qarab) va ogohlantirish boti. Har birining tokeni alohida, tokensiz bot o‘chiq turadi. Token olish va sozlash: [docs/telegram-bots.md](docs/telegram-bots.md)
- **Oldindan yozilish** (`/admin/appointments`) va botda onlayn yozilish: avval filial, keyin shifokor va vaqt; eslatmalar Telegram yoki SMS orqali
- **Tibbiy yozuvlar**: ko‘rik yozuvi (qoralama → imzo), shablonlar, chop etish
- **Onlayn to‘lov** (Payme, Click) va **SMS** (Eskiz): kalitlar `.env` ga yozilgandan keyin ishlaydi
- **Laboratoriya jurnallari**: kritik natijalar, mikrobiologiya, IFA/PZR seriyalari, harorat, yo‘q qilish, boshqa laboratoriyaga yuborish
- **Gigiyena o‘quvi**: guruhlar, test natijalari, guvohnomalar
- **Ikki bosqichli kirish**: xodimlar uchun autentifikator ilovasi
- **Veb-sayt boshqaruvi** (`/admin/website`, ruxsat `WEBSITE_MANAGE`): klinika saytidagi yangiliklar/maqolalar (4 tilda, muqova rasmi, qoralama/chop etish) va bosh sahifa matnlari. Sayt alohida loyiha bo‘lib, ma'lumotni login talab qilmaydigan `/api/v1/website/*` API'dan oladi

## 2. Arxitektura

- **Frontend**: Nuxt 4 · Vue 3 · TypeScript · Nuxt UI v4 · Tailwind CSS v4 · Pinia · VueUse · @nuxtjs/i18n (uz/ru/en/tr) · ECharts · socket.io-client
- **Backend**: NestJS 11 · TypeORM · PostgreSQL 16 · JWT (access + refresh rotation) · RBAC · class-validator · Swagger · Socket.IO (+ Redis adapter) · exceljs · pdfkit
- **Infra**: Docker Compose (frontend, backend, postgres, redis)

Xodimlar uchun qisqa qo‘llanma: [docs/qollanma.md](docs/qollanma.md)

Batafsil: [docs/architecture.md](docs/architecture.md) · [docs/database.md](docs/database.md) · [docs/api.md](docs/api.md) · [docs/queue-system.md](docs/queue-system.md) · [docs/appointments.md](docs/appointments.md) · [docs/medical-records.md](docs/medical-records.md) · [docs/roles-permissions.md](docs/roles-permissions.md) · [docs/deployment.md](docs/deployment.md) · [docs/telegram-bots.md](docs/telegram-bots.md) · [docs/moving-old-data.md](docs/moving-old-data.md)

```
shifoxona/
├── backend/                 # NestJS API (domain modullar: src/modules/*)
├── frontend/                # Nuxt 4 SPA (app/pages, app/components, app/composables …)
├── docker/postgres/         # init.sql (extensionlar)
├── deploy/                  # install.sh, auto-update.sh (avto-yangilanish agenti), nginx shabloni
├── docs/                    # hujjatlar
├── docker-compose.yml       # dev
├── docker-compose.prod.yml  # prod override
├── .env.example
└── README.md
```

## 3. Talablar

- **Docker orqali ishga tushirish:** Docker 24+ va Docker Compose v2. Boshqa hech narsa o‘rnatish shart emas.
- **Lokal ishlab chiqish:** Node.js 22+ (npm 10+). PostgreSQL 16 va Redis 7 o‘rniga Docker konteynerlaridan foydalanish mumkin (7-bo‘lim).
- **Smoke testlar:** `poppler-utils` paketi (`pdfinfo`, `pdftotext`, `pdfimages`) — shartnoma PDF'ini tekshirish uchun.

## 4. O‘rnatish

```bash
git clone https://github.com/Qoshmurod/Clinika-more.git && cd Clinika-more
cp .env.example .env
```

`.env` git'da saqlanmaydi, `.env.example` esa development qiymatlari bilan tayyor: lokal ishga tushirish uchun nusxa olishning o‘zi kifoya.

## 5. Environment o‘zgaruvchilari

Hammasi `.env.example`da izohlari bilan berilgan. Asosiylari:

| O‘zgaruvchi | Default | Izoh |
|---|---|---|
| `FRONTEND_PORT` / `BACKEND_PORT` | 3000 / 4000 | host portlari |
| `POSTGRES_HOST_PORT` / `REDIS_HOST_PORT` | 5433 / 6380 | host portlari (konteyner ichida 5432/6379) |
| `DATABASE_HOST, _PORT, _NAME, _USER, _PASSWORD` | postgres, 5432, shifoxona … | PostgreSQL |
| `JWT_SECRET`, `JWT_REFRESH_SECRET` | — | **prod'da albatta almashtiring** |
| `JWT_EXPIRES_IN` / `JWT_REFRESH_EXPIRES_IN` | 15m / 7d | token muddati |
| `REDIS_HOST`, `REDIS_PORT`, `REDIS_PASSWORD` | redis, 6379 | Socket.IO adapter |
| `CORS_ORIGINS` | http://localhost:3000 | vergul bilan ajratilgan |
| `PUBLIC_APP_URL` | http://localhost:3000 | shartnoma PDF'idagi QR-kod shu manzildagi `/verify-contract/<token>` sahifasini ochadi |
| `BODY_LIMIT` | 5mb | so‘rov hajmi limiti |
| `TIMEZONE` | Asia/Tashkent | "bugun" va hisobotlar shu zonada |
| `RUN_MIGRATIONS` / `RUN_SEED` / `SEED_DEMO_DATA` | true | konteyner startida |
| `NUXT_PUBLIC_API_BASE` / `NUXT_PUBLIC_WS_URL` | http://localhost:4000/api/v1 / http://localhost:4000 | brauzer backend'ga shu manzil orqali ulanadi |
| `UPDATE_TIME` / `UPDATE_BRANCH` | 22:00 / main | avto-yangilanish: kechki yangilanish vaqti (`TIMEZONE` zonasida) va kuzatiladigan branch (faqat production, `deploy/install.sh` yozadi) |

Secret'lar kodda hardcode qilinmagan — backend startda env'ni validatsiya qiladi va yetishmasa ishga tushmaydi.

## 6. Docker orqali ishga tushirish

```bash
docker compose up -d --build     # image'larni yig‘ib, 4 ta servisni ishga tushiradi
docker compose ps                # postgres, redis, backend, frontend — hammasi "(healthy)"
docker compose logs -f backend   # migratsiya va seed jarayonini kuzatish (Ctrl+C — chiqish)
```

Birinchi ishga tushishda backend konteyneri ketma-ket: migratsiyalarni qo‘llaydi → seed qiladi (akkauntlar, bo‘limlar, xizmatlar, 60 kunlik demo ma'lumot) → API'ni ishga tushiradi. Birinchi build internet tezligiga qarab bir necha daqiqa oladi, keyingilari — o‘nlab soniya. Frontend backend "healthy" bo‘lgandan keyingina ishga tushadi.

| | URL |
|---|---|
| Frontend | http://localhost:3000 |
| API | http://localhost:4000/api/v1 |
| Swagger | http://localhost:4000/api/docs |
| Health | http://localhost:4000/api/v1/health |
| TV navbat ekrani | http://localhost:3000/display (filiallar bir nechta bo‘lsa: `/display?branch=KOD`) |
| Kiosk | http://localhost:3000/kiosk (panel01) |
| Shartnomani tekshirish | `http://localhost:3000/verify-contract/<token>` (PDF'dagi QR-koddan ochiladi) |

Port band bo‘lsa `.env`da boshqa port bering (masalan `FRONTEND_PORT=3100`, `BACKEND_PORT=4100`) va unga mos ravishda `CORS_ORIGINS`, `PUBLIC_APP_URL`, `APP_URL`, `NUXT_PUBLIC_API_BASE`, `NUXT_PUBLIC_WS_URL`ni ham o‘zgartiring, so‘ng `docker compose up -d` ni qayta bering.

**Demo shartnoma.** Seed bemor shartnomalarini yaratmaydi. Quyidagi skript faol, yarmi to‘langan shartnoma yaratadi va uning xodim sahifasi hamda QR tekshiruv havolalarini chiqaradi (host'da Node.js kerak):

```bash
cd backend && node test/smoke/demo-contract.mjs
```

**Yangilash** (yangi kod tortilgandan keyin): `git pull && docker compose up -d --build` — yangi migratsiyalar konteyner startida avtomatik qo‘llanadi.

**To‘xtatish:** `docker compose down` — konteynerlar o‘chadi, ma'lumotlar saqlanib qoladi.
`docker compose down -v` esa **bazani butunlay o‘chiradi** (qaytarib bo‘lmaydi); keyingi `up`da toza baza va demo ma'lumot qayta yaratiladi.

## 7. Lokal ishlab chiqish (Docker'siz app)

Agar avval butun stack Docker'da ishga tushirilgan bo‘lsa, 3000/4000 portlarini bo‘shating: `docker compose stop frontend backend`.

```bash
# faqat DB va Redis konteynerda
docker compose up -d postgres redis

# backend
cd backend
npm install
DATABASE_HOST=localhost DATABASE_PORT=5433 REDIS_HOST=localhost REDIS_PORT=6380 npm run migration:run
DATABASE_HOST=localhost DATABASE_PORT=5433 REDIS_HOST=localhost REDIS_PORT=6380 npm run seed
DATABASE_HOST=localhost DATABASE_PORT=5433 REDIS_HOST=localhost REDIS_PORT=6380 npm run start:dev

# frontend (boshqa terminalda)
cd frontend
npm install
npm run dev            # http://localhost:3000
```

Backend `.env`ni loyiha ildizidan (`../.env`) va `backend/.env`dan o‘qiydi, haqiqiy environment o‘zgaruvchilari esa ulardan ustun turadi. Ildizdagi `.env`da `DATABASE_HOST=postgres` (Docker ichidagi nom) yozilgani uchun yuqoridagi buyruqlarda `localhost` va host portlari alohida beriladi. Har safar yozmaslik uchun `backend/.env` yaratib, shu to‘rt qatorni (`DATABASE_HOST=localhost`, `DATABASE_PORT=5433`, `REDIS_HOST=localhost`, `REDIS_PORT=6380`) yozib qo‘ying — u git'ga tushmaydi.

Frontend ildizdagi `.env`ni o‘qimaydi: default holatda u `http://localhost:4000` dagi backend'ga ulanadi. Backend boshqa portda bo‘lsa: `NUXT_PUBLIC_API_BASE=http://localhost:4100/api/v1 NUXT_PUBLIC_WS_URL=http://localhost:4100 npm run dev`.

Dev rejimda sahifa birinchi marta ochilganda Vite uni kompilyatsiya qiladi — bir necha soniya oq ekran bo‘lishi normal. `npm install` chiqaradigan `install-scripts` ogohlantirishi (npm 11) ishga ta'sir qilmaydi.

## 8. Database migratsiya

`synchronize` hech qachon yoqilmaydi — sxema faqat migratsiyalar orqali o‘zgaradi.

```bash
cd backend
npm run migration:run                                         # qo‘llash
npm run migration:revert                                      # oxirgisini qaytarish
npm run migration:generate -- src/database/migrations/Name    # entity o‘zgarishidan yangi migratsiya
```

Docker'da backend konteyneri startda migratsiyalarni avtomatik qo‘llaydi.

## 9. Seed

```bash
cd backend && npm run seed
```

Seed idempotent (qayta ishga tushirish xavfsiz). U quyidagilarni yaratadi:
- `admin01` (SUPER_ADMIN) va `panel01` (KIOSK) — har doim; "Administrator" va "Registrator" rollari
- faqat `SEED_DEMO_DATA=true` bo‘lsa: `registrar01`, `manager01` va 5 ta shifokor akkaunti (production'da yaratilmaydi)
- 5 ta bo‘lim (Kardiologiya **A**, Laboratoriya **L**, UZI **U**, Terapiya **T**, Nevrologiya **N**) va har biriga bir nechta xizmat (narx, kod, davomiylik)
- xizmat ↔ shifokor biriktirishlari, tizim sozlamalari
- `SEED_DEMO_DATA=true` bo‘lsa, dashboard grafiklari to‘lishi uchun 60 kunlik demo bemor/to‘lov/navbat tarixi

## 10. API

REST, prefiks `/api/v1`. Barcha javoblar bir xil formatda:

```json
{ "success": true, "data": { }, "meta": { "page": 1, "limit": 20, "total": 125, "totalPages": 7 } }
{ "success": false, "error": { "statusCode": 409, "code": "CONFLICT", "message": "...", "path": "...", "timestamp": "..." } }
```

Asosiy resurslar: `/auth`, `/profile`, `/users`, `/doctors`, `/departments`, `/services`, `/patients` (+ `/patients/import`), `/kiosk`, `/kiosk-requests`, `/registrations`, `/payments`, `/day-close`, `/organization-contracts`, `/guarantee-letters`, `/contracts`, `/patient-contracts`, `/queues`, `/reports`, `/roles`, `/permissions`, `/audit`, `/login-history`, `/settings`, `/system`, `/health`. Barcha list endpointlarda `page, limit, search, sortBy, sortOrder` va filterlar bor.

To‘liq kontrakt: [docs/api.md](docs/api.md).

## 11. Swagger

http://localhost:4000/api/docs — "Authorize" tugmasiga `POST /auth/login`dan olingan `accessToken`ni kiriting.
Production'da (`NODE_ENV=production`) Swagger o‘chiq: API xaritasi tashqariga ko‘rinmasin. Kerak bo‘lsa `.env.production`da `SWAGGER_ENABLED=true` qiling.

## 12. Default akkauntlar (development)

| Hisob | Login | Parol | Qachon yaratiladi |
|---|---|---|---|
| Super admin | `admin01` | `admin01` | doim |
| Kiosk | `panel01` | `panel01` | doim |
| Registrator (rol "Registrator") | `registrar01` | `registrar01` | faqat `SEED_DEMO_DATA=true` |
| Boshqaruvchi (rol "Administrator", super adminsiz; `PAYMENTS_EDIT` ni boshqalarga bera oladi) | `manager01` | `manager01` | faqat `SEED_DEMO_DATA=true` |
| Shifokorlar | `doctor01` … `doctor05` | login bilan bir xil | faqat `SEED_DEMO_DATA=true` |
| Laboratoriya mudiri | `labhead01` | login bilan bir xil | faqat `SEED_DEMO_DATA=true` |

Demo akkauntlar (paroli login bilan bir xil) production serverda yaratilmaydi: u yerda `SEED_DEMO_DATA=false`, `admin01` va `panel01` parollarini esa `deploy/install.sh` tasodifiy qilib beradi.

> ⚠️ `NODE_ENV=production`da seed qilingan akkauntlar `mustChangePassword=true` bo‘ladi: parol almashtirilmaguncha barcha API'lar `403 PASSWORD_CHANGE_REQUIRED` qaytaradi va frontend foydalanuvchini `/change-password`ga yo‘naltiradi. Parollar bcrypt bilan hash qilinadi.

## 13. Rollar va ruxsatlar

Backend'da global `JwtAuthGuard` (hamma endpoint default yopiq) + `AccessGuard`: `@Roles()` (akkaunt turi) va `@Permissions()` (66 ta ruxsatdan istalgani yetarli). Metod darajasidagi qoida klass darajasidagisini **almashtiradi**; super admin barcha `@Permissions` tekshiruvidan o‘tadi, lekin faqat shifokor/kiosk uchun yo‘llardan (`/queues/my`) emas. Har bir so‘rovda foydalanuvchi, uning roli va ruxsatlari DB'dan qayta o‘qiladi — bloklangan xodim yoki o‘zgargan ruxsat darhol kuchga kiradi. Frontend route guard (`middleware/auth.global.ts`) faqat UX uchun; himoya backend'da.

Ruxsat katalogi `GET /permissions/catalog`dan olinadi. Rol yaratish va ruxsat berish — super admin sahifalarida. Endpoint → ruxsat matritsasi, delegatsiya qoidalari, real-time xonalar: [docs/roles-permissions.md](docs/roles-permissions.md).

## 14. Navbat tizimi

- Raqam: `<bo‘lim prefiksi><kunlik tartib raqami>` → `A19`, `L7`, `U103`. Har kuni (Asia/Tashkent) 1 dan boshlanadi.
- Generatsiya atomik: `queue_counters` jadvalida `INSERT … ON CONFLICT DO UPDATE SET last_number = last_number + 1 RETURNING` checkout transaction ichida + `UNIQUE(queue_date, ticket_number)`. 10 ta registrator bir vaqtda ishlasa ham dublikat chiqmaydi.
- Bemor bir nechta shifokorga yozilsa — har bir shifokor uchun alohida talon.
- Statuslar: `WAITING → CALLED → IN_PROGRESS → COMPLETED`, shuningdek `SKIPPED` (kelmadi, qayta navbatga qo‘yish mumkin) va `CANCELLED`. Noto‘g‘ri o‘tish → `409`.
- Real-time: Socket.IO `/realtime` — `queue:called`, `queue:updated`, `kiosk:new`. TV ekrani ovozli e'lon qiladi: *"A19 navbatdagi bemor, 204-xonaga marhamat."* (ovoz moduli `VoiceProvider` interfeysi orqali almashtiriladi).

Batafsil: [docs/queue-system.md](docs/queue-system.md).

## 15. To‘lov tizimi

- Turlar: `CASH` (Naqd), `CARD` (Karta), `TRANSFER` (Bank o‘tkazmasi), `CONTRACT` (Shartnoma — ro‘yxatdan faol tashkilot shartnomasi tanlanadi, `contractId`)
- Holatlar: `PAID`, `PARTIALLY_PAID`, `UNPAID`, `REFUNDED`, `CANCELLED`
- Har bir pul harakati `payment_transactions`da (`PAYMENT` / `REFUND`) — qisman to‘lov, keyinroq qo‘shimcha to‘lov, qisman/to‘liq refund qo‘llab-quvvatlanadi
- Checkout (bemor + to‘lov + itemlar + shartnoma + navbat + audit) **bitta DB transaction** — xato bo‘lsa to‘liq rollback
- Dublikat to‘lovdan himoya: `idempotencyKey` (UNIQUE)
- `payment_items` xizmat nomi/narxini snapshot qiladi; narx o‘zgarishi `service_price_history`da va auditda saqlanadi
- To‘lanmagan to‘lovni bekor qilish (`cancel`) yoki to‘langanini qaytarish (`refund`, `PAYMENTS_EDIT`) — kutayotgan navbatlar avtomatik bekor bo‘ladi
- **Tahrirlash** (`PATCH /payments/:id`): sabab majburiy; faqat qaytarilmagan va hamma pul harakati yaratilgan kunida bo‘lgan to‘lov. Eski qiymat auditda qoladi, hisobotlar to‘g‘ri chiqadi
- **O‘chirish** (`DELETE /payments/:id`, `PAYMENTS_DELETE`): soft delete + sabab; to‘lov ro‘yxat, hisobot, dashboard va bemor tarixidan chiqadi, kutayotgan talonlar bekor bo‘ladi
- **Kunni yopish**: kassir kun qatorlarini (har pul harakati o‘z turi bo‘yicha) tasdiqlaydi; yopilgan kunning mavjud to‘lovlarini o‘zgartirib bo‘lmaydi (`409 DAY_CLOSED`), yangi to‘lov olish mumkin (`closedAfter` belgisi). Qayta ochish — faqat super admin

**Bemor shartnomalari (paket xizmatlar).** Registrator bemor bilan shartnoma tuzadi (tashxis, xizmatlar soni va chegirmali narxi,
to‘lov shartlari), PDF'ni chop etadi va bemor imzolagach faollashtiradi. Shartnoma summasi bo‘lib to‘lanadi; bemor kelganda
registratura "Shartnomadan foydalanish" orqali to‘lovsiz talon beradi (qarzga ruxsat bo‘lmasa — faqat to‘langan summa doirasida).
PDF'dagi QR-kod `/verify-contract/<token>` ommaviy sahifasini ochadi.

## 16. Hisobotlar

Admin → Hisobotlar: to‘lovlar (sana/oraliq, shifokor, xizmat, bo‘lim, to‘lov turi, status), bemorlar, xizmatlar, shifokorlar, bo‘limlar, navbatlar (o‘rtacha kutish/xizmat vaqti), audit log, kirish tarixi. Dashboard: bugungi bemorlar, xizmatlar, to‘lovlar, tushum (Naqd/Karta/Shartnoma), kutayotganlar, faol shifokorlar va kunlik/haftalik/oylik/yillik grafiklar. Tushum cash-flow asosida (to‘lovlar − refundlar).

## 17. Excel / PDF export

`GET /api/v1/reports/export/:type?format=xlsx|pdf&<filterlar>` — `type`: `payments, patients, services, doctors, queues, audit, login-history`. Fayl sarlavhasida davr va jami ko‘rsatkichlar bo‘ladi (masalan, `01.09.2026 - 30.09.2026 · Jami bemorlar: 1 245 · Jami tushum: 154 200 000 UZS`). Chek: `GET /payments/:id/receipt/pdf` (80 mm termoprinter formati) yoki brauzerdan print. Eksport va chek `?lang=uz|uz-cyrl|ru|en|tr` tilida chiqadi (berilmasa `Accept-Language`, u ham bo‘lmasa uz). Frontend UI tilini o‘zi yuboradi.

## 18. Production deployment

### Production: bitta buyruq bilan o‘rnatish

Toza Ubuntu 22.04/24.04 serverda repozitoriyani klonlab, root sifatida bitta skriptni ishga tushiring:

```bash
git clone <repo-url> /opt/clinika && cd /opt/clinika
sudo bash deploy/install.sh                                   # http://SERVER_IP
sudo bash deploy/install.sh clinic.example.uz admin@mail.uz   # https://clinic.example.uz (certbot)
```

Skript Docker, swap, tasodifiy sirli `.env.production`, nginx (va HTTPS), hamda avto-yangilanish agentini (`/etc/cron.d/clinika-auto-update`) o‘rnatadi; `admin01` va `panel01` parollarini ekranga chiqaradi va `/root/clinika-admin.txt` (chmod 600) ga yozadi. Yangilanish: «Hozir yangilash» tugmasi (`SYSTEM_UPDATE` ruxsati) yoki har kuni `UPDATE_TIME` (default 22:00); build xato bo‘lsa eski versiya ishlashda davom etadi, har yangilanishdan oldin bazadan zaxira olinadi. Shaxsiy repo uchun deploy key, zaxiradan tiklash va agent sozlamalari: [docs/deployment.md](docs/deployment.md) (3-bo‘lim).

### Qo‘lda


```bash
cp .env.example .env.production   # secret'lar, domenlar, NODE_ENV=production, SEED_DEMO_DATA=false
docker compose -f docker-compose.yml -f docker-compose.prod.yml --env-file .env.production up -d --build
```

Nginx + HTTPS, WebSocket proxy, masshtablash, backup va tekshiruv ro‘yxati: [docs/deployment.md](docs/deployment.md).

## 19. Testlar va tekshiruvlar

```bash
# backend
cd backend
npm run lint                                  # TypeScript tekshiruvi
npm test                                      # unit testlar (jest)
node test/smoke/run-all.mjs                   # hamma smoke testlar ketma-ket (CI ham shuni ishga tushiradi)
node test/smoke/checkout.smoke.mjs            # → OK (7 scenarios)
node test/smoke/patient-contracts.smoke.mjs   # → OK (42 scenarios)
node test/smoke/cash-report-features.smoke.mjs # rollar, ruxsatlar, delegatsiya, audit ko‘rinishi
node test/smoke/cash-stream.smoke.mjs          # TRANSFER, to‘lovni tahrirlash/o‘chirish, kunni yopish
node test/smoke/files-stream.smoke.mjs         # tashkilot shartnomalari, kafolat xatlari, bemor import/o‘chirish
node test/smoke/system-stream.smoke.mjs        # kontakt panel va yangilanish holati (UPDATE_STATE_DIR yo‘q papkaga qaratilgan backend bilan)
node test/smoke/lab-results.smoke.mjs          # tahlil natijalari: kutayotganlar, yuklash qoidalari, o‘chirish, bot sozlamasi (→ OK (12 scenarios))
node test/smoke/branches.smoke.mjs             # filiallar: hech bir endpoint boshqa filial ma'lumotini bermaydi (→ OK (15 scenarios))
node test/smoke/staff-bot.smoke.mjs            # xodimlar boti: ulash, ruxsatlar, xabarnomalar (→ OK (7 scenarios))
node test/smoke/realtime-rooms.mjs             # ruxsatga asoslangan real-time xonalar (manager01 va kiosk)

# frontend
cd frontend
npm run typecheck
npm run check:i18n                            # uz/uz-cyrl/ru/en/tr kalitlari mosligi
npm run gen:uz-cyrl                           # uz-cyrl.json ni uz.json dan qayta yaratish (uz.json o‘zgarganda)
npm run build
```

Barcha smoke testlar demo seed (`SEED_DEMO_DATA=true`: `manager01`, `registrar01`, shifokorlar) kerak. Ular ishlab turgan backend'ga (default `http://localhost:4000/api/v1`, boshqa manzil — `API_BASE=...`) demo seed bilan ulanadi va bazaga "Smoke…" nomli test bemorlar va shartnomalar qo‘shadi — ularni **faqat development bazasida** ishlating.

## 20. Muammolar va yechimlar

| Belgi | Sabab va yechim |
|---|---|
| `required variable DATABASE_PASSWORD is missing a value` | `.env` yo‘q — `cp .env.example .env` |
| `port is already allocated` / `address already in use` | Port band — `.env`da `FRONTEND_PORT`, `BACKEND_PORT`, `POSTGRES_HOST_PORT`, `REDIS_HOST_PORT`ni o‘zgartiring (6-bo‘lim) |
| Frontend ochiladi, lekin login ishlamaydi (brauzer konsolida network yoki CORS xatosi) | `NUXT_PUBLIC_API_BASE` backend'ning haqiqiy manziliga, `CORS_ORIGINS` esa frontend manziliga mos emas — `.env`ni tuzatib, `docker compose up -d` |
| Backend "(healthy)" bo‘lmayapti | `docker compose logs backend` — odatda env validatsiyasi yoki migratsiya xatosi yoziladi |
| Shartnoma PDF'idagi QR-kod `localhost`ni ochadi | `PUBLIC_APP_URL`ga frontend'ning haqiqiy manzilini yozing va `docker compose up -d` (backend yangi qiymat bilan qayta yaratiladi) |
| Demo ma'lumotlardan toza bazaga qaytish kerak | `docker compose down -v && docker compose up -d` — ⚠️ barcha ma'lumot o‘chadi |
