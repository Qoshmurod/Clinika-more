import type { BotLang } from '../patient-bot/entities/telegram-chat.entity';

/** Every text of the staff bot. Buttons are matched back by their exact label in either language. */
const TEXTS = {
  uz: {
    btnQueue: '🎫 Navbatim',
    btnBookings: '📅 Yozilganlar',
    btnReport: '📊 Bugungi hisobot',
    btnLab: '🧪 Laboratoriya',
    btnReagents: '📦 Kam qolgan reagentlar',
    btnRefresh: '🔄 Yangilash',
    btnNotify: '🔔 Xabarnomalar',
    btnLanguage: '🌐 Til',
    btnUnlink: '🚪 Botdan uzish',
    chooseLanguage: 'Tilni tanlang / Выберите язык',
    notLinked: 'Bu bot faqat xodimlar uchun.\n\nUlash: dasturga kiring → pastdagi ismingiz → «Profil» → «Xavfsizlik» → «Telegram botni ulash».',
    badCode: 'Havola eskirgan yoki ishlatilgan. Profil sahifasidan yangisini oling.',
    linked: '✅ {name}, siz ulandingiz.\n\nMenyuda faqat sizga ruxsat berilgan bo‘limlar ko‘rinadi. Bemorlarning ismi va natijalari botga yuborilmaydi.',
    menu: '{name}, kerakli bo‘limni tanlang.',
    openApp: 'Avval dasturga kirib, parol yoki ikki bosqichli kirishni sozlang. Shundan keyin bot ishlaydi.',
    noAccess: 'Bu bo‘limga ruxsatingiz yo‘q.',
    tooMany: 'Juda ko‘p so‘rov. Bir daqiqadan keyin urinib ko‘ring.',
    queueTitle: '🎫 Bugungi navbatim · {time}',
    queueCounts: 'Kutmoqda: {waiting}\nQabulda: {active}\nYakunlandi: {done}\nKelmadi: {skipped}',
    queueNow: 'Hozir: {numbers}',
    queueNext: 'Keyingilar: {numbers}',
    bookingsTitle: '📅 Yozilganlar',
    bookingsDay: '{day}: {count} ta\n{times}',
    bookingsNone: '{day}: yo‘q',
    confirmed: ' ✅',
    reportTitle: '📊 Bugun, {date} · {time}',
    reportBody:
      'Bemorlar: {patients} (yangi {newPatients})\nXizmatlar: {services}\nTushum: {total} {currency}\n  naqd {cash} · karta {card}\n  o‘tkazma {transfer} · shartnoma {contract}\nQaytarildi: {refunded} {currency}\nQarz: {debt} {currency}\n\nKutmoqda: {waiting} · Yakunlandi: {completed}',
    reportBranches: '🏥 Filiallar bo‘yicha:',
    reportBranch: '{name}: {total} {currency}, yakunlangan ko‘rik {visits}',
    eveningReport: '🌙 Kun yakuni',
    labTitle: '🧪 Laboratoriya · {time}',
    labCritical: '🚨 Qabul qilinmagan kritik natijalar: {count}',
    labApprove: '✍️ Tasdiq kutmoqda: natija {reports}, bayonnoma {protocols}',
    reagentsTitle: '📦 Tugagan: {out} · Kam qolgan: {low}',
    reagentsOk: '📦 Hamma reagent yetarli.',
    reagentsMore: '… yana {count} ta',
    critical: '🚨 Kritik natija\nRaqami: {reference}\n\nDasturda oching va qabul qiling.',
    open: 'Ochish',
    notifyOn: '🔔 Xabarnomalar yoqildi: kritik natijalar va kun yakuni hisoboti (ruxsatingizga qarab).',
    notifyOff: '🔕 Xabarnomalar o‘chirildi. Menyu ishlayveradi.',
    languageSet: 'Til o‘zgartirildi.',
    unlinked: 'Hisobingiz botdan uzildi.',
  },
  ru: {
    btnQueue: '🎫 Моя очередь',
    btnBookings: '📅 Записи',
    btnReport: '📊 Отчёт за сегодня',
    btnLab: '🧪 Лаборатория',
    btnReagents: '📦 Заканчиваются реагенты',
    btnRefresh: '🔄 Обновить',
    btnNotify: '🔔 Уведомления',
    btnLanguage: '🌐 Язык',
    btnUnlink: '🚪 Отвязать бота',
    chooseLanguage: 'Tilni tanlang / Выберите язык',
    notLinked: 'Этот бот только для сотрудников.\n\nПодключение: войдите в программу → ваше имя внизу → «Профиль» → «Безопасность» → «Подключить Telegram-бота».',
    badCode: 'Ссылка устарела или уже использована. Возьмите новую на странице профиля.',
    linked: '✅ {name}, вы подключены.\n\nВ меню видны только разрешённые вам разделы. Имена и результаты пациентов в бот не отправляются.',
    menu: '{name}, выберите раздел.',
    openApp: 'Сначала войдите в программу и настройте пароль или двухэтапный вход. После этого бот заработает.',
    noAccess: 'У вас нет доступа к этому разделу.',
    tooMany: 'Слишком много запросов. Попробуйте через минуту.',
    queueTitle: '🎫 Моя очередь сегодня · {time}',
    queueCounts: 'Ожидают: {waiting}\nНа приёме: {active}\nЗавершено: {done}\nНе подошли: {skipped}',
    queueNow: 'Сейчас: {numbers}',
    queueNext: 'Следующие: {numbers}',
    bookingsTitle: '📅 Записи',
    bookingsDay: '{day}: {count}\n{times}',
    bookingsNone: '{day}: нет',
    confirmed: ' ✅',
    reportTitle: '📊 Сегодня, {date} · {time}',
    reportBody:
      'Пациенты: {patients} (новых {newPatients})\nУслуги: {services}\nПоступления: {total} {currency}\n  наличные {cash} · карта {card}\n  перечисление {transfer} · договор {contract}\nВозвраты: {refunded} {currency}\nДолг: {debt} {currency}\n\nОжидают: {waiting} · Завершено: {completed}',
    reportBranches: '🏥 По филиалам:',
    reportBranch: '{name}: {total} {currency}, завершено приёмов {visits}',
    eveningReport: '🌙 Итоги дня',
    labTitle: '🧪 Лаборатория · {time}',
    labCritical: '🚨 Не подтверждены критические результаты: {count}',
    labApprove: '✍️ Ждут утверждения: результаты {reports}, протоколы {protocols}',
    reagentsTitle: '📦 Закончились: {out} · Мало: {low}',
    reagentsOk: '📦 Всех реагентов достаточно.',
    reagentsMore: '… ещё {count}',
    critical: '🚨 Критический результат\nНомер: {reference}\n\nОткройте в программе и подтвердите получение.',
    open: 'Открыть',
    notifyOn: '🔔 Уведомления включены: критические результаты и итоги дня (по вашим правам).',
    notifyOff: '🔕 Уведомления выключены. Меню продолжает работать.',
    languageSet: 'Язык изменён.',
    unlinked: 'Ваш аккаунт отвязан от бота.',
  },
} as const satisfies Record<BotLang, Record<string, string>>;

export type StaffTextKey = keyof (typeof TEXTS)['uz'];

export const staffText = (lang: BotLang | null, key: StaffTextKey, vars: Record<string, string | number> = {}): string =>
  TEXTS[lang ?? 'uz'][key].replace(/\{(\w+)\}/g, (all, name: string) => (name in vars ? String(vars[name]) : all));

export const STAFF_SECTIONS = ['queue', 'bookings', 'report', 'lab', 'reagents'] as const;
export type StaffSection = (typeof STAFF_SECTIONS)[number];
export type StaffButton = StaffSection | 'notify' | 'language' | 'unlink';

export const STAFF_BUTTONS: Record<StaffButton, StaffTextKey> = {
  queue: 'btnQueue',
  bookings: 'btnBookings',
  report: 'btnReport',
  lab: 'btnLab',
  reagents: 'btnReagents',
  notify: 'btnNotify',
  language: 'btnLanguage',
  unlink: 'btnUnlink',
};

export const staffButtonOf = (text: string): StaffButton | null =>
  (Object.keys(STAFF_BUTTONS) as StaffButton[]).find((b) => (['uz', 'ru'] as const).some((l) => TEXTS[l][STAFF_BUTTONS[b]] === text)) ?? null;
