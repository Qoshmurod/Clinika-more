# 2026-11-04 — Super admin: rol darajasida delegatsiya, rol biriktirish va yashirinlik

## Maqsad

- Super admin rol yaratadi va rol ichidagi ruxsatlarni **"Boshqalarga bera oladi"** deb belgilaydi. Shu roldagi xodim belgilangan ruxsatlarni boshqa xodimlarga ulasha oladi.
- Shunday xodim (delegat) boshqa xodimga **rol biriktira oladi**, lekin faqat o'z doirasidagi rolni.
- Super admin boshqalarga **ko'rinmaydi**: xodimlar ro'yxatida, ruxsatlar sahifasida, audit logda va kirish tarixida. Super adminlar bir-birining audit va kirish yozuvlarini ham ko'rmaydi.

## Qabul qilingan qarorlar (foydalanuvchi bilan kelishilgan)

| Savol | Qaror |
|---|---|
| Delegatsiya qanday ishlaydi | Rol darajasida ulashish va xodimga rol biriktirish. Rol yaratish va tahrirlash faqat super admin'da qoladi |
| Super admin qayerda yashiriladi | Xodimlar ro'yxati, ruxsatlar sahifasi, audit va kirish tarixi. Super adminlar bir-birining audit va kirish yozuvlarini ham ko'rmaydi |
| Super admin harakatlari bazaga yoziladimi | Ha, yoziladi, lekin yashiriladi. Muammo yoki tekshiruv bo'lganda iz qoladi |
| Super adminlar bir-birini xodimlar ro'yxatida ko'radimi | Ha. Aks holda bir super admin boshqasini boshqara olmaydi (bloklash, parolni tiklash, "kamida bitta faol super admin" qoidasi) |

## Nima o'zgardi

### Backend

- **Migratsiya** `1793000500000-RoleGrantable`: `role_permissions.can_grant` ustuni qo'shildi (default `false`).
- **Effektiv ruxsatlar** (`common/permissions/effective-permissions.ts`). Xodim ulasha oladigan ruxsatlar (`grantable`) endi ikki manbadan yig'iladi: roldagi `can_grant` belgili ruxsatlar va `can_grant` belgili to'g'ridan-to'g'ri ruxsatlar.
- **Rollar** (`/roles`, faqat super admin). `grantable` maydoni qo'shildi, u rol ruxsatlari ichida bo'lishi shart, aks holda 400 qaytadi. Tahrirlashda `grantable` yuborilmasa, rolda qolgan ruxsatlarning belgilari saqlanadi. O'zgarishlar audit'ga yoziladi.
- **Rol biriktirish**, yangi endpointlar:
  - `GET /permissions/roles` — joriy foydalanuvchi biriktira oladigan rollar.
  - `PUT /permissions/users/:userId/role` `{ roleId | null }` — xodimga rol berish yoki rolni olib tashlash.
  - Delegat uchun qoidalar (`checkRoleAssignment`, `canAssignRole`):
    - rolning barcha ruxsatlari delegatning `grantable` ro'yxatida bo'lishi kerak;
    - rolda "bera oladi" belgisi bo'lmasligi kerak, chunki qayta ulashish huquqini faqat super admin beradi;
    - xodimning hozirgi rolini olib tashlash uchun ham shu shartlar bajarilishi kerak;
    - delegat o'z rolini o'zgartira olmaydi.
  - SUPER_ADMIN va KIOSK hisoblariga rol berilsa, 400 qaytadi. Har bir o'zgarish audit'ga yoziladi.
- **Yashirinlik**:
  - `GET /users` super admin bo'lmaganlarga super admin hisoblarini ko'rsatmaydi.
  - `GET/PATCH/DELETE /users/:id` va `GET /users/:id/login-history` super admin hisobi uchun **404** qaytaradi. Oldin 403 edi, endi hisob borligi ham bilinmaydi.
  - `GET /audit`, `GET /login-history` va ularning eksportlari: super admin yozuvlarini **faqat o'sha super adminning o'zi** ko'radi.

### Frontend

- **Rollar sahifasi**: rol formasida har bir belgilangan ruxsat yonida "Boshqalarga bera oladi" tugmasi bor. Jadvalda nechta ruxsat ulashilishi badge bilan ko'rsatiladi.
- **Ruxsatlar sahifasi**: tanlangan xodim uchun "Rol" tanlovi. Delegat ro'yxatda faqat o'zi biriktira oladigan rollarni ko'radi. Rolni o'zgartirib bo'lmasa, sababi yoziladi.
- i18n: yangi kalitlar 5 tilda (uz, uz-cyrl, ru, en, tr). `uz-cyrl` `npm run gen:uz-cyrl` bilan qayta generatsiya qilindi.

### Hujjatlar va testlar

- `docs/roles-permissions.md`, `docs/api.md`, `README.md` yangilandi.
- Unit testlar: rol biriktirish qoidalari va roldan kelgan `grantable` uchun 8 ta yangi test. Jami 336 ta test, hammasi o'tdi.
- Smoke testlar yangi qoidaga moslandi (`cash-report-features`, `final-fix-core`), ikkalasi ham to'liq o'tdi:
  - super admin hisobi uchun endi 403 emas, 404 kutiladi;
  - xodimlar ro'yxatida super admin yo'qligi tekshiriladi.
- Ishlab turgan backend'da qo'lda yozilgan end-to-end ssenariy o'tkazildi. 25 ta tekshiruv: rol yaratish, rol biriktirish, delegat cheklovlari, yashirinlik, super adminlar bir-biridan yashirinligi. Hammasi o'tdi, test ma'lumotlari tozalandi.

## Bilib qo'yish kerak

- Super admin bo'lmagan xodimga hozircha **ko'rinib qoladigan** joylar ham bor: chekdagi "Kassir" ismi, to'lovlar va navbat yozuvlaridagi "kim qildi" maydonlari. Ular bu ish doirasiga kirmadi.
- Test uchun yaratilgan `e2eadmin` super admin hisobi **nofaol qilindi**, lekin bazadan o'chirilmadi, chunki audit va kirish tarixida iz qoldirgan. Faqat dev bazada.
- Real-time xonalar ulanish paytida belgilanadi: ruxsat yoki rol o'zgarsa, socket qayta ulangandan keyin kuchga kiradi (eski qoida, o'zgarmadi).

## Qo'shimcha: audit log faqat super admin uchun

Foydalanuvchi talabi: audit log manager rolida ham bo'lmasin va butunlay faqat super admin'da qolsin.

- `AUDIT_VIEW` ruxsati **katalogdan olib tashlandi**. Ruxsatlar soni 28 tadan 27 taga tushdi, "Audit" bo'limi ham ruxsatlar ro'yxatidan ketdi.
- `GET /audit` endi `@Roles(SUPER_ADMIN)` bilan himoyalangan, uni hech qanday ruxsat ochmaydi. Audit eksporti (`/reports/export/audit`) ham faqat super admin uchun, boshqalarga 403 qaytadi.
- Migratsiya `1793000600000-AuditSuperAdminOnly` `AUDIT_VIEW`ni barcha rollardan (Administrator ham) va xodimlarning ruxsatlaridan o'chirdi. Uni qayta berib bo'lmaydi: so'rov 400 qaytaradi.
- Frontend: "Audit log" menyusi va sahifasi faqat super admin'ga ko'rinadi.
- Unit testlar, ikkala smoke test va hujjatlar yangilandi. Hammasi o'tdi.

## Shu kuni oldinroq qilingan ishlar

- `feature/cash-report-features` `main`ga to'liq o'tkazildi (fast-forward). `feature/contracts`dan faqat kirill tili va chek/eksport tarjimasi ko'chirildi (`edb1d83`). Ikkala branch o'chirildi.
- Loyiha lokal dev rejimida ishga tushirildi: Postgres va Redis Docker'da, backend va frontend hot reload bilan.
