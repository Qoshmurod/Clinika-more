import type { BotLang } from './entities/telegram-chat.entity';

export const BOT_LANGS: readonly BotLang[] = ['uz', 'ru'];
export const isBotLang = (v: unknown): v is BotLang => v === 'uz' || v === 'ru';

/** Every text the bot sends. Buttons are matched back by their exact label in either language. */
const TEXTS = {
  uz: {
    chooseLanguage: 'Tilni tanlang / Выберите язык',
    btnShareContact: '📱 Raqamni yuborish',
    btnMyResults: '📄 Natijalarim',
    btnSearch: '🔍 Natija qidirish',
    btnLanguage: '🌐 Til',
    btnLogout: '🚪 Chiqish',
    btnMore: 'Yana ▶️',
    welcome: 'Assalomu alaykum! {hospital} botida tahlil natijalaringizni olasiz.',
    askName: '🔍 Natijangizni topish uchun familiya, ism va tug‘ilgan yilingizni yozing.\nMasalan: Karimov Aziz 1990',
    contactRequired: '📱 Natija faqat klinikada yozilgan raqamingiz egasiga beriladi: «Raqamni yuborish» tugmasi bilan raqamingizni tasdiqlang. Shundan keyin yangi natijalar o‘zi keladi.',
    needContact: '📱 Natijani ko‘rish uchun «Raqamni yuborish» tugmasini bosing. Raqamingiz klinikada yozilgan raqam bilan bir xil bo‘lsa, natija shu yerda ochiladi.',
    contactVerified: '✅ Raqamingiz tasdiqlandi. Qidiruvni tekshiryapman…',
    phoneUseButton: 'Raqamni yozish yetarli emas. «📱 Raqamni yuborish» tugmasini bosing, Telegram raqamingizni o‘zi yuboradi.',
    welcomeContact: '📱 «Raqamni yuborish» tugmasini bosing — natijalaringiz tayyor bo‘lishi bilan shu yerga keladi.',
    menuLinked: 'Natijalaringizni ko‘rish uchun «📄 Natijalarim» tugmasini bosing.',
    notOwnContact: 'Iltimos, faqat o‘zingizning raqamingizni «📱 Raqamni yuborish» tugmasi orqali yuboring.',
    linked: '✅ Raqamingiz tasdiqlandi.\nBemor: {names}\n\nYangi natijalar tayyor bo‘lishi bilan shu yerga yuboriladi.',
    linkedNoPatient:
      '✅ Raqamingiz tasdiqlandi, lekin klinikada bu raqam bilan bemor topilmadi.\nRo‘yxatdan o‘tishda shu raqamni ayting — natijalaringiz shu yerga keladi.\nMa’lumot uchun: {clinicPhone}',
    notLinked: 'Avval «📱 Raqamni yuborish» tugmasini bosing.',
    searchPrompt: 'Familiya, ism va tug‘ilgan yilingizni yozing.\nMasalan: Karimov Aziz 1990',
    searchDisabled: 'Qidiruv o‘chirilgan. «📱 Raqamni yuborish» tugmasidan foydalaning.',
    searchBadFormat: 'Tushunmadim. Familiya, ism va tug‘ilgan yilni yozing, masalan: Karimov Aziz 1990',
    searchNotFound: 'Sizning raqamingiz bilan bunday bemor topilmadi. Ism va yilni tekshiring. Klinikada boshqa raqam yozilgan bo‘lsa, registraturaga murojaat qiling: {clinicPhone}',
    searchFound: 'Bemor: {names}',
    tooMany: 'Juda ko‘p urinish. Birozdan keyin qayta urinib ko‘ring.',
    noResultsLinked: 'Hozircha natijalar yo‘q. Natija tayyor bo‘lishi bilan shu yerga yuboriladi.',
    noResults: 'Bu bemorda hozircha natijalar yo‘q.',
    resultsHeader: '📄 Natijalar: {count} ta. Ochish uchun tanlang:',
    resultCaption: '🧪 {title}\n👤 {patient}\n📅 {date}',
    resultNote: '📝 {note}',
    newResult: '🔔 Natijangiz tayyor!',
    retracted: '⚠️ Avval yuborilgan «{title}» natijasi klinika tomonidan bekor qilindi.',
    feedbackAsk: '⭐ {hospital} xizmatini 1 dan 5 gacha baholang:',
    feedbackRated: '{stars} Rahmat! Xohlasangiz, fikringizni bitta xabarda yozib qoldiring.',
    btnSkip: 'O‘tkazib yuborish',
    feedbackSaved: '🙏 Rahmat, fikringiz qabul qilindi!',
    feedbackSkipped: 'Rahmat!',
    sampleRejected:
      '⚠️ {patient}, topshirgan namunangiz («{type}») tahlil uchun yaroqsiz bo‘lib chiqdi.\nSabab: {reason}\n\nIltimos, klinikaga kelib namunani qayta topshiring. Ma’lumot uchun: {clinicPhone}',
    loggedOut: 'Raqamingiz botdan uzildi, natijalar endi yuborilmaydi. Qayta ulanish uchun «📱 Raqamni yuborish» tugmasini bosing.',
    accessExpired: 'Bu ro‘yxat eskirgan. Qaytadan qidiring yoki «📄 Natijalarim» tugmasini bosing.',
    fileFailed: 'Faylni yuborib bo‘lmadi. Birozdan keyin qayta urinib ko‘ring.',
    languageSet: 'Til o‘zgartirildi.',
  },
  ru: {
    chooseLanguage: 'Tilni tanlang / Выберите язык',
    btnShareContact: '📱 Отправить номер',
    btnMyResults: '📄 Мои результаты',
    btnSearch: '🔍 Найти результат',
    btnLanguage: '🌐 Язык',
    btnLogout: '🚪 Выйти',
    btnMore: 'Ещё ▶️',
    welcome: 'Здравствуйте! В боте {hospital} вы получаете результаты анализов.',
    askName: '🔍 Чтобы найти результат, напишите фамилию, имя и год рождения.\nНапример: Каримов Азиз 1990',
    contactRequired: '📱 Результат выдаётся только владельцу номера, записанного в клинике: подтвердите номер кнопкой «Отправить номер». После этого новые результаты будут приходить сами.',
    needContact: '📱 Чтобы увидеть результат, нажмите «Отправить номер». Если номер совпадает с записанным в клинике, результат откроется здесь.',
    contactVerified: '✅ Номер подтверждён. Проверяю поиск…',
    phoneUseButton: 'Набранного номера недостаточно. Нажмите «📱 Отправить номер» — Telegram отправит ваш номер сам.',
    welcomeContact: '📱 Нажмите «Отправить номер» — результаты придут сюда, как только будут готовы.',
    menuLinked: 'Чтобы посмотреть результаты, нажмите «📄 Мои результаты».',
    notOwnContact: 'Пожалуйста, отправьте только свой номер кнопкой «📱 Отправить номер».',
    linked: '✅ Номер подтверждён.\nПациент: {names}\n\nНовые результаты будут приходить сюда, как только будут готовы.',
    linkedNoPatient:
      '✅ Номер подтверждён, но пациент с этим номером в клинике не найден.\nПри регистрации назовите этот номер — результаты придут сюда.\nСправки: {clinicPhone}',
    notLinked: 'Сначала нажмите кнопку «📱 Отправить номер».',
    searchPrompt: 'Напишите фамилию, имя и год рождения.\nНапример: Каримов Азиз 1990',
    searchDisabled: 'Поиск отключён. Воспользуйтесь кнопкой «📱 Отправить номер».',
    searchBadFormat: 'Не понял. Напишите фамилию, имя и год рождения, например: Каримов Азиз 1990',
    searchNotFound: 'С вашим номером такой пациент не найден. Проверьте имя и год. Если в клинике записан другой номер, обратитесь в регистратуру: {clinicPhone}',
    searchFound: 'Пациент: {names}',
    tooMany: 'Слишком много попыток. Попробуйте немного позже.',
    noResultsLinked: 'Пока результатов нет. Результат придёт сюда, как только будет готов.',
    noResults: 'У этого пациента пока нет результатов.',
    resultsHeader: '📄 Результатов: {count}. Выберите, чтобы открыть:',
    resultCaption: '🧪 {title}\n👤 {patient}\n📅 {date}',
    resultNote: '📝 {note}',
    newResult: '🔔 Ваш результат готов!',
    retracted: '⚠️ Отправленный ранее результат «{title}» отозван клиникой.',
    feedbackAsk: '⭐ Оцените работу {hospital} от 1 до 5:',
    feedbackRated: '{stars} Спасибо! Если хотите, напишите отзыв одним сообщением.',
    btnSkip: 'Пропустить',
    feedbackSaved: '🙏 Спасибо, ваш отзыв принят!',
    feedbackSkipped: 'Спасибо!',
    sampleRejected:
      '⚠️ {patient}, сданный вами образец («{type}») оказался непригодным для анализа.\nПричина: {reason}\n\nПожалуйста, приходите в клинику и сдайте образец повторно. Справки: {clinicPhone}',
    loggedOut: 'Номер отвязан от бота, результаты больше не придут. Чтобы подключиться снова, нажмите «📱 Отправить номер».',
    accessExpired: 'Этот список устарел. Повторите поиск или нажмите «📄 Мои результаты».',
    fileFailed: 'Не удалось отправить файл. Попробуйте немного позже.',
    languageSet: 'Язык изменён.',
  },
} as const;

export type BotTextKey = keyof (typeof TEXTS)['uz'];

export const botText = (lang: BotLang | null, key: BotTextKey, params?: Record<string, string | number>): string => {
  const raw: string = TEXTS[lang ?? 'uz'][key];
  if (!params) return raw;
  return raw.replace(/\{(\w+)\}/g, (m, name: string) => (name in params ? String(params[name]) : m));
};

/** Which menu button a text is, in either language (null: not a button). */
export const buttonOf = (text: string): 'myResults' | 'search' | 'language' | 'logout' | null => {
  for (const lang of BOT_LANGS) {
    const t = TEXTS[lang];
    if (text === t.btnMyResults) return 'myResults';
    if (text === t.btnSearch) return 'search';
    if (text === t.btnLanguage) return 'language';
    if (text === t.btnLogout) return 'logout';
  }
  return null;
};
