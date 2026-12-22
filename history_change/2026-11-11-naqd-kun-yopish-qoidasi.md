# 2026-11-11 — Naqd to‘lov: kun yopilgach Hisobotlarda «Karta» bo‘lib ko‘rinadi

## Qoida
- Kun yopilguncha hamma joyda to‘lov mijoz to‘lagan turda ko‘rinadi (naqd — NAQD).
- «Kunni yopish» sahifasida faqat naqd to‘lovlar turadi. Karta / o‘tkazma / shartnoma u yerda ko‘rinmaydi.
- Kun yopilib, naqd qatori tasdiqlangach, o‘sha naqd **Hisobotlar sahifasida va Excel/PDF eksportda** «Karta» bo‘lib
  ko‘rinadi (summa kartochkalari, dinamika grafigi, to‘lovlar jadvali).
- Dashboard, To‘lovlar ro‘yxati va chek doim haqiqiy turni ko‘rsatadi — o‘zgarmagan.
- Super admin kunni qayta ochsa, o‘sha kunning naqdi Hisobotlarda yana NAQD bo‘lib ko‘rinadi.
- Bazadagi yozuvlar o‘zgarmaydi, migratsiya yo‘q.

## O‘zgargan fayllar
- backend: `day-close/domain/cash-confirmation.ts` (yangi), `day-close/day-close.service.ts`,
  `reports/reports.service.ts`, `reports/reports.controller.ts`, `payments/entities/payment.entity.ts`,
  `exports/exports.service.ts`
- frontend: `pages/admin/reports.vue`, `pages/admin/day-close.vue`, `components/day-close/DayCloseSummary.vue`,
  `types/api.ts`, `i18n/locales/*` (faqat «Kunni yopish» sarlavhasi)

## Eslatma
- Hisobotlardagi «To‘lov turi» filtri haqiqiy tur bo‘yicha ishlaydi (Karta tanlansa, yopilgan naqd ro‘yxatga kirmaydi).
