/**
 * Staff-facing translations of the API's English error messages.
 *
 * Services throw plain English messages; the exception filter runs them through `translateError`, so a cashier who works
 * in Uzbek or Russian does not get an English toast. `{0}`, `{1}` … match any text and are carried over. A message
 * without an entry is returned unchanged: adding one here is optional, never required for the code to work.
 */
import { Lang } from './i18n.types';

type Row = readonly [en: string, uz: string, ru: string];

const ROWS: readonly Row[] = [
  // Common
  ['Internal server error', 'Serverda xatolik yuz berdi. Qayta urinib ko‘ring', 'Ошибка сервера. Попробуйте ещё раз'],
  ['Too many requests, please slow down', 'So‘rovlar juda ko‘p. Biroz kutib turing', 'Слишком много запросов. Подождите немного'],
  ['You do not have permission to perform this action', 'Bu amal uchun ruxsatingiz yo‘q', 'У вас нет прав на это действие'],
  ['Authentication required', 'Tizimga kiring', 'Войдите в систему'],
  ['Password change required before using the system', 'Avval parolni almashtiring', 'Сначала смените пароль'],
  ['The date is in the future', 'Sana kelajakda', 'Дата в будущем'],
  ['The time is in the future', 'Vaqt kelajakda', 'Время в будущем'],
  ['dateTo is before dateFrom', 'Tugash sanasi boshlanish sanasidan oldin', 'Конечная дата раньше начальной'],
  ['Nothing to change', 'O‘zgartiradigan narsa yo‘q', 'Нечего менять'],

  // Sign-in
  ['Invalid login or password', 'Login yoki parol noto‘g‘ri', 'Неверный логин или пароль'],
  ['Account is disabled. Contact the administrator.', 'Akkaunt o‘chirilgan. Administratorga murojaat qiling.', 'Аккаунт отключён. Обратитесь к администратору.'],
  ['User account is not active', 'Akkaunt faol emas', 'Аккаунт не активен'],
  ['Too many failed attempts. Try again later.', 'Noto‘g‘ri urinishlar juda ko‘p. Keyinroq urinib ko‘ring.', 'Слишком много неудачных попыток. Попробуйте позже.'],
  ['The login code has expired. Sign in again.', 'Kirish kodi eskirgan. Qaytadan kiring.', 'Код входа истёк. Войдите снова.'],
  ['Wrong login code', 'Kirish kodi noto‘g‘ri', 'Неверный код входа'],
  ['Could not send the login code to Telegram. Try again in a minute.', 'Kirish kodi Telegramga yuborilmadi. Bir daqiqadan keyin urinib ko‘ring.', 'Не удалось отправить код в Telegram. Повторите через минуту.'],
  ['This code was already used. Wait for the next one.', 'Bu kod ishlatilgan. Keyingi kodni kuting.', 'Этот код уже использован. Дождитесь следующего.'],
  ['The QR code has expired. Start again.', 'QR-kod eskirgan. Qaytadan boshlang.', 'QR-код устарел. Начните заново.'],
  ['The clock of the phone and of the server differ', 'Telefon va server soati farq qilyapti', 'Время на телефоне и на сервере различается'],
  ['Connect an authenticator app before using the system', 'Avval autentifikator ilovasini ulang', 'Сначала подключите приложение-аутентификатор'],
  ['Your role must use an authenticator app', 'Sizning rolingiz uchun autentifikator ilovasi majburiy', 'Для вашей роли приложение-аутентификатор обязательно'],
  ['No authenticator app is connected', 'Autentifikator ilovasi ulanmagan', 'Приложение-аутентификатор не подключено'],
  ['Enter the code of the authenticator app', 'Autentifikator ilovasidagi kodni kiriting', 'Введите код из приложения-аутентификатора'],
  ['Disconnect your own authenticator app in your profile', 'O‘z ilovangizni profilingizda uzing', 'Своё приложение отключите в профиле'],
  ['Too many wrong codes today. Use a recovery code or ask the administrator.', 'Bugun noto‘g‘ri kodlar juda ko‘p. Tiklash kodidan foydalaning yoki administratorga murojaat qiling.', 'Сегодня слишком много неверных кодов. Используйте код восстановления или обратитесь к администратору.'],
  ['Wrong password', 'Parol noto‘g‘ri', 'Неверный пароль'],
  ['Old password is incorrect', 'Eski parol noto‘g‘ri', 'Старый пароль неверен'],
  ['New password must differ from the old one', 'Yangi parol eskisidan farq qilishi kerak', 'Новый пароль должен отличаться от старого'],

  // Not found
  ['Patient not found', 'Bemor topilmadi', 'Пациент не найден'],
  ['Payment not found', 'To‘lov topilmadi', 'Платёж не найден'],
  ['Queue ticket not found', 'Navbat chiptasi topilmadi', 'Талон не найден'],
  ['Kiosk request not found', 'Kiosk murojaati topilmadi', 'Заявка из киоска не найдена'],
  ['Contract not found', 'Shartnoma topilmadi', 'Договор не найден'],
  ['Contract file not found', 'Shartnoma fayli topilmadi', 'Файл договора не найден'],
  ['Client not found', 'Mijoz topilmadi', 'Клиент не найден'],
  ['Service not found', 'Xizmat topilmadi', 'Услуга не найдена'],
  ['Department not found', 'Bo‘lim topilmadi', 'Отделение не найдено'],
  ['Department does not exist', 'Bunday bo‘lim yo‘q', 'Такого отделения нет'],
  ['Doctor not found', 'Shifokor topilmadi', 'Врач не найден'],
  ['Doctor profile not found for this user', 'Bu foydalanuvchining shifokor profili yo‘q', 'У этого пользователя нет профиля врача'],
  ['User not found', 'Foydalanuvchi topilmadi', 'Пользователь не найден'],
  ['Role not found', 'Rol topilmadi', 'Роль не найдена'],
  ['Package not found', 'Paket topilmadi', 'Пакет не найден'],
  ['Guarantee letter not found', 'Kafolat xati topilmadi', 'Гарантийное письмо не найдено'],
  ['Reagent not found', 'Reagent topilmadi', 'Реагент не найден'],
  ['Equipment not found', 'Uskuna topilmadi', 'Оборудование не найдено'],
  ['Control material not found', 'Nazorat materiali topilmadi', 'Контрольный материал не найден'],
  ['Sample not found', 'Namuna topilmadi', 'Проба не найдена'],
  ['Lab test not found', 'Tahlil topilmadi', 'Анализ не найден'],
  ['Lab report not found', 'Tahlil natijasi topilmadi', 'Результат анализа не найден'],
  ['Lab result not found', 'Tahlil natijasi topilmadi', 'Результат анализа не найден'],
  ['Result not found', 'Natija topilmadi', 'Результат не найден'],

  // Queue
  ['No doctor profile', 'Shifokor profili yo‘q', 'Нет профиля врача'],
  ['Not your visit', 'Bu ko‘rik sizniki emas', 'Это не ваш приём'],
  ['The visit has not started', 'Ko‘rik hali boshlanmagan', 'Приём ещё не начат'],
  ['The visit is cancelled', 'Ko‘rik bekor qilingan', 'Приём отменён'],
  ['The note is empty', 'Yozuv bo‘sh', 'Запись пуста'],
  ['The template is empty', 'Shablon bo‘sh', 'Шаблон пуст'],
  ['Template not found', 'Shablon topilmadi', 'Шаблон не найден'],
  ['Visit not found', 'Ko‘rik topilmadi', 'Приём не найден'],
  ['This note belongs to another department', 'Bu yozuv boshqa bo‘limniki', 'Эта запись другого отделения'],
  ['Only a signed note can be printed', 'Faqat imzolangan yozuvni chop etish mumkin', 'Напечатать можно только подписанную запись'],
  ['Note not found', 'Yozuv topilmadi', 'Запись не найдена'],
  ['The note is signed and can no longer be changed', 'Yozuv imzolangan, uni endi o‘zgartirib bo‘lmaydi', 'Запись подписана, изменить её нельзя'],
  ['The note was changed in another window', 'Yozuv boshqa oynada o‘zgartirilgan', 'Запись изменена в другом окне'],
  ['Only a signed note can have an addendum', 'Qo‘shimcha faqat imzolangan yozuvga kiritiladi', 'Дополнить можно только подписанную запись'],
  ['diagnosisCode must look like I10 or J45.0', 'Kasallik kodi I10 yoki J45.0 ko‘rinishida bo‘lishi kerak', 'Код диагноза должен быть вида I10 или J45.0'],
  ['Not your patient', 'Bu sizning bemoringiz emas', 'Это не ваш пациент'],
  ['This patient is not in your queue', 'Bu bemor sizning navbatingizda emas', 'Этого пациента нет в вашей очереди'],
  ['You cannot manage the queue', 'Navbatni boshqarish uchun ruxsatingiz yo‘q', 'У вас нет прав управлять очередью'],
  ['Finish the current patient before starting the next one', 'Avval joriy bemorning qabulini yakunlang', 'Сначала завершите приём текущего пациента'],
  ['Ticket has no doctor assigned', 'Chiptaga shifokor biriktirilmagan', 'К талону не прикреплён врач'],
  ['Cannot move a ticket in status {0}', 'Chiptani o‘tkazib bo‘lmaydi, holati: {0}', 'Нельзя перевести талон, статус: {0}'],
  ["Ticket is already in today's queue", 'Chipta allaqachon bugungi navbatda', 'Талон уже в сегодняшней очереди'],
  ['The receipt validity period has passed', 'Chekning amal qilish muddati tugagan', 'Срок действия чека истёк'],
  ['Only tickets of the last {0} days can be restored', 'Faqat oxirgi {0} kunlik chiptalarni tiklash mumkin', 'Восстановить можно только талоны за последние {0} дней'],
  ['The contract has no remaining quantity for these services, so the ticket cannot be restored', 'Shartnomada bu xizmatlar qolmagan, chiptani tiklab bo‘lmaydi', 'По договору эти услуги закончились, талон нельзя восстановить'],
  ['A ticket of this payment was already called or visited', 'Bu to‘lov chiptasi allaqachon chaqirilgan yoki qabul qilingan', 'Талон этого платежа уже вызван или принят'],
  ['Target doctor is not active', 'Tanlangan shifokor faol emas', 'Выбранный врач не активен'],
  ['Target doctor is not accepting patients', 'Tanlangan shifokor hozir qabul qilmayapti', 'Выбранный врач сейчас не принимает'],
  ['Target doctor does not provide all services of this ticket', 'Tanlangan shifokor chiptadagi barcha xizmatlarni ko‘rsatmaydi', 'Выбранный врач оказывает не все услуги талона'],

  // Kiosk and checkout
  ['Some selected services are not available at the moment', 'Tanlangan xizmatlarning ba’zilari hozir mavjud emas', 'Некоторые выбранные услуги сейчас недоступны'],
  ['Request is being processed by another registrar', 'Murojaatni boshqa registrator rasmiylashtirmoqda', 'Заявку оформляет другой регистратор'],
  ['Request is already {0}', 'Murojaat holati allaqachon: {0}', 'Статус заявки уже: {0}'],
  ['Kiosk request is already {0}', 'Murojaat holati allaqachon: {0}', 'Статус заявки уже: {0}'],
  ['Service "{0}" is not active', '«{0}» xizmati faol emas', 'Услуга «{0}» не активна'],
  ['Doctor {0} is not active', 'Shifokor {0} faol emas', 'Врач {0} не активен'],
  ['Doctor {0} is not accepting patients now', 'Shifokor {0} hozir qabul qilmayapti', 'Врач {0} сейчас не принимает'],
  ['Doctor {0} does not provide "{1}"', 'Shifokor {0} «{1}» xizmatini ko‘rsatmaydi', 'Врач {0} не оказывает услугу «{1}»'],
  ['Duplicate service/doctor pair in items', 'Bir xizmat bir shifokorga ikki marta tanlangan', 'Одна услуга у одного врача выбрана дважды'],
  ['Service "{0}" needs a measured amount ({1})', '«{0}» uchun miqdorni kiriting ({1})', 'Укажите количество для «{0}» ({1})'],
  ['Service "{0}" is counted in whole ochko', '«{0}» faqat butun ochkoda hisoblanadi', '«{0}» считается только в целых очко'],
  ['Service "{0}": received amount is too small', '«{0}»: tushgan summa juda kichik', '«{0}»: полученная сумма слишком мала'],
  ['Service "{0}" has no price to divide the received amount by', '«{0}» xizmatining narxi kiritilmagan', 'У услуги «{0}» не указана цена'],
  ['This checkout was saved and its payment has since been deleted — start a new checkout', 'Bu to‘lov saqlangan va keyin o‘chirilgan. Yangidan rasmiylashtiring', 'Этот платёж был сохранён и затем удалён. Оформите заново'],
  ['Registering a new patient needs PATIENTS_CREATE', 'Yangi bemor qo‘shish uchun ruxsatingiz yo‘q', 'У вас нет прав добавлять пациентов'],
  ['Entering a payment for an earlier day needs PAYMENTS_BACKDATE', 'O‘tgan kunga to‘lov kiritish uchun ruxsatingiz yo‘q', 'У вас нет прав вводить платёж задним числом'],
  ['A kiosk request is always booked on today', 'Kiosk murojaati faqat bugungi kunga rasmiylashtiriladi', 'Заявка из киоска оформляется только сегодняшним днём'],
  ['A payment cannot be entered for a future day', 'Kelajakdagi kunga to‘lov kiritib bo‘lmaydi', 'Нельзя ввести платёж будущим днём'],
  ['A payment can be entered at most {0} days back', 'To‘lovni ko‘pi bilan {0} kun orqaga kiritish mumkin', 'Платёж можно ввести не более чем на {0} дней назад'],

  // Payments
  ['Payment is already fully paid', 'To‘lov to‘liq to‘langan', 'Платёж уже полностью оплачен'],
  ['Payment is already cancelled', 'To‘lov allaqachon bekor qilingan', 'Платёж уже отменён'],
  ['Payment is cancelled', 'To‘lov bekor qilingan', 'Платёж отменён'],
  ['Payment is {0}', 'To‘lov holati: {0}', 'Статус платежа: {0}'],
  ['Payment has money received — refund it instead of cancelling', 'Bu to‘lov bo‘yicha pul olingan: bekor qilish emas, qaytarish kerak', 'По платежу получены деньги: оформите возврат, а не отмену'],
  ['A visit of this payment is in progress — finish or cancel it first', 'Bu to‘lov bo‘yicha qabul ketmoqda. Avval uni yakunlang yoki bekor qiling', 'По этому платежу идёт приём. Сначала завершите или отмените его'],
  ['A ticket of this payment was already called — its services cannot change', 'Bu to‘lov chiptasi chaqirilgan, xizmatlarini o‘zgartirib bo‘lmaydi', 'Талон уже вызван, услуги изменить нельзя'],
  ['Amount exceeds remaining balance ({0})', 'Summa qolgan qarzdan katta ({0})', 'Сумма больше остатка ({0})'],
  ['paidAmount ({0}) exceeds total ({1})', 'To‘langan summa ({0}) jami summadan ({1}) katta', 'Оплаченная сумма ({0}) больше итога ({1})'],
  ['Refund exceeds refundable amount ({0})', 'Qaytarish summasi mumkin bo‘lganidan katta ({0})', 'Сумма возврата больше доступной ({0})'],
  ['Nothing to refund', 'Qaytariladigan pul yo‘q', 'Возвращать нечего'],
  ['Nothing to refund: the money covers services already used', 'Qaytariladigan pul yo‘q: u ko‘rsatilgan xizmatlarga sarflangan', 'Возвращать нечего: деньги покрывают оказанные услуги'],
  ['contractId is required when method = CONTRACT', 'Tashkilot shartnomasini tanlang', 'Выберите договор организации'],
  ['This payment also has services of other departments', 'Bu to‘lovda boshqa bo‘limlarning xizmatlari ham bor', 'В платеже есть услуги других отделений'],
  ['Services of other departments are not allowed', 'Boshqa bo‘limlar xizmatlariga ruxsatingiz yo‘q', 'Услуги других отделений вам недоступны'],
  ['This payment belongs to a patient contract — use the contract endpoints', 'Bu to‘lov bemor shartnomasiga tegishli: uni shartnoma sahifasida boshqaring', 'Платёж относится к договору пациента: управляйте им на странице договора'],

  // Day close
  ['Reopening a day needs the DAY_REOPEN permission', 'Kunni qayta ochish uchun ruxsatingiz yo‘q', 'У вас нет прав открыть день заново'],
  ['Day {0} is not closed', '{0} kuni yopilmagan', 'День {0} не закрыт'],
  ['A future day cannot be closed', 'Kelajakdagi kunni yopib bo‘lmaydi', 'Будущий день закрыть нельзя'],
  ['Select at least one line', 'Kamida bitta qatorni belgilang', 'Отметьте хотя бы одну строку'],

  // Patient contracts
  ['Contract is not activated yet', 'Shartnoma hali faollashtirilmagan', 'Договор ещё не активирован'],
  ['Contract is {0}', 'Shartnoma holati: {0}', 'Статус договора: {0}'],
  ['Contract expired on {0}', 'Shartnoma muddati {0} da tugagan', 'Срок договора истёк {0}'],
  ['Contract has no services', 'Shartnomada xizmat yo‘q', 'В договоре нет услуг'],
  ['Only a cancelled contract can be refunded', 'Pul faqat bekor qilingan shartnoma bo‘yicha qaytariladi', 'Возврат возможен только по отменённому договору'],
  ['A visit of this contract is in progress — complete or cancel it before cancelling the contract', 'Shartnoma bo‘yicha qabul ketmoqda. Avval uni yakunlang yoki bekor qiling', 'По договору идёт приём. Сначала завершите или отмените его'],
  ['A service can appear only once in a contract', 'Bir xizmat shartnomada faqat bir marta bo‘ladi', 'Услуга может быть в договоре только один раз'],
  ['Service "{0}" is priced per {1} and cannot be added to a patient contract', '«{0}» narxi {1} bo‘yicha hisoblanadi, uni bemor shartnomasiga qo‘shib bo‘lmaydi', 'Цена «{0}» считается за {1}, её нельзя добавить в договор пациента'],
  ['Price of "{0}" cannot exceed the catalogue price ({1})', '«{0}» narxi katalogdagi narxdan ({1}) oshmasin', 'Цена «{0}» не может быть выше цены каталога ({1})'],
  ['validUntil cannot be in the past', 'Amal qilish muddati o‘tgan sana bo‘lmasin', 'Срок действия не может быть в прошлом'],
  ['This contract also has services of other departments', 'Bu shartnomada boshqa bo‘limlarning xizmatlari ham bor', 'В договоре есть услуги других отделений'],

  // Catalog, staff and roles
  ['Department code {0} already exists', '{0} kodli bo‘lim allaqachon bor', 'Отделение с кодом {0} уже есть'],
  ['Queue prefix {0} is already used', '{0} navbat harfi band', 'Буква очереди {0} уже занята'],
  ['Service code {0} already exists', '{0} kodli xizmat allaqachon bor', 'Услуга с кодом {0} уже есть'],
  ['This code is already used', 'Bu kod band', 'Этот код уже занят'],
  ['The package is not available', 'Paket hozir mavjud emas', 'Пакет сейчас недоступен'],
  ['A package needs at least two services', 'Paketda kamida ikkita xizmat bo‘lishi kerak', 'В пакете должно быть минимум две услуги'],
  ['A service can be in a package only once', 'Bir xizmat paketda faqat bir marta bo‘ladi', 'Услуга может быть в пакете только один раз'],
  ['Login is already taken', 'Bu login band', 'Этот логин уже занят'],
  ['A role with this name already exists', 'Bunday nomli rol allaqachon bor', 'Роль с таким названием уже есть'],
  ['You cannot deactivate yourself', 'O‘zingizni o‘chirib qo‘ya olmaysiz', 'Нельзя отключить самого себя'],
  ['You cannot change your own role', 'O‘z rolingizni o‘zgartira olmaysiz', 'Нельзя изменить собственную роль'],
  ['You cannot change your own role or deactivate yourself', 'O‘z rolingizni o‘zgartira yoki o‘zingizni o‘chira olmaysiz', 'Нельзя изменить свою роль или отключить себя'],
  ['You cannot change your own permissions', 'O‘z ruxsatlaringizni o‘zgartira olmaysiz', 'Нельзя изменить собственные права'],
  ['At least one active super admin must remain', 'Kamida bitta faol super admin qolishi kerak', 'Должен остаться хотя бы один активный суперадмин'],
  ['Only a super admin can reset a password', 'Parolni faqat super admin tiklaydi', 'Сбросить пароль может только суперадмин'],
  ['Only a super admin can assign a role', 'Rolni faqat super admin biriktiradi', 'Назначить роль может только суперадмин'],
  ['Only a super admin can manage roles', 'Rollarni faqat super admin boshqaradi', 'Ролями управляет только суперадмин'],

  // Laboratory
  ['Enter at least one value', 'Kamida bitta qiymat kiriting', 'Введите хотя бы одно значение'],
  ['«{0}»: enter a number', '«{0}»: son kiriting', '«{0}»: введите число'],
  ['«{0}»: choose one of the answers', '«{0}»: javoblardan birini tanlang', '«{0}»: выберите один из ответов'],
  ['The person who sent the result cannot approve it', 'Natijani kiritgan xodim uni o‘zi tasdiqlay olmaydi', 'Отправивший результат не может его утвердить'],
  ['The person who uploaded the file cannot approve it', 'Faylni yuklagan xodim uni o‘zi tasdiqlay olmaydi', 'Загрузивший файл не может его утвердить'],
  ['Only a rejected sample can be replaced', 'Faqat rad etilgan namunani almashtirish mumkin', 'Заменить можно только забракованную пробу'],
  ['Cannot move a {0} sample to {1}', 'Namuna holatini o‘zgartirib bo‘lmaydi: {0} → {1}', 'Нельзя изменить статус пробы: {0} → {1}'],
  ['Not possible for a {0} report', 'Natijaning hozirgi holatida mumkin emas: {0}', 'Невозможно в текущем статусе результата: {0}'],
  ['Not possible for a {0} group', 'Guruhning hozirgi holatida mumkin emas: {0}', 'Невозможно в текущем статусе группы: {0}'],
  ['The person who sent the group cannot approve it', 'Guruhni yuborgan xodim uni o‘zi tasdiqlay olmaydi', 'Отправивший группу не может её утвердить'],
  ['Training group not found', 'O‘quv guruhi topilmadi', 'Учебная группа не найдена'],
  ['Temperature point not found', 'Harorat o‘lchash joyi topilmadi', 'Точка измерения температуры не найдена'],
  ['Enter at least one temperature limit', 'Haroratning kamida bitta chegarasini kiriting', 'Укажите хотя бы один предел температуры'],
  ['The device of a point cannot be changed: add a new point', 'O‘lchash joyining uskunasi o‘zgarmaydi: yangi joy qo‘shing', 'Прибор точки не меняется: добавьте новую точку'],
  ['No reading is planned for this time', 'Bu vaqtga o‘lchov rejalashtirilmagan', 'На это время измерение не запланировано'],
  ['This reading is already entered', 'Bu o‘lchov allaqachon kiritilgan', 'Это измерение уже внесено'],
  ['The reading is within its range', 'O‘lchov ruxsat etilgan chegarada', 'Измерение в пределах нормы'],
  ['Write why the temperature was not measured', 'Harorat nega o‘lchanmaganini yozing', 'Укажите, почему температура не измерена'],
  ['Reading not found', 'O‘lchov topilmadi', 'Измерение не найдено'],
  ['The sample is in the disposal log', 'Namuna yo‘q qilingan deb yozilgan', 'Образец записан как уничтоженный'],
  ['Choose the sample', 'Namunani tanlang', 'Выберите образец'],
  ['Write what is disposed of', 'Nima yo‘q qilinganini yozing', 'Укажите, что уничтожено'],
  ['A sample is listed twice', 'Namuna ikki marta kiritilgan', 'Образец указан дважды'],
  ['The analysis of a sample is not finished', 'Namunaning tahlili tugamagan', 'Анализ образца не завершён'],
  ['The sample was received after this time', 'Namuna bu vaqtdan keyin qabul qilingan', 'Образец принят позже этого времени'],
  ['A sample is already in the disposal log', 'Namuna yo‘q qilish jurnaliga yozilgan', 'Образец уже внесён в журнал уничтожения'],
  ['The entry is not waiting for confirmation', 'Yozuv tasdiqlashni kutmayapti', 'Запись не ожидает подтверждения'],
  ['Another person has to confirm the disposal', 'Yo‘q qilinganini boshqa xodim tasdiqlashi kerak', 'Уничтожение должен подтвердить другой сотрудник'],
  ['The entry is already cancelled', 'Yozuv allaqachon bekor qilingan', 'Запись уже отменена'],
  ['Disposal entry not found', 'Yo‘q qilish yozuvi topilmadi', 'Запись об уничтожении не найдена'],
  ['Write what the other laboratory is asked for', 'Boshqa laboratoriyadan nima so‘ralayotganini yozing', 'Укажите, что требуется от другой лаборатории'],
  ['The due day is before the day of sending', 'Muddat yuborilgan kundan oldin', 'Срок раньше дня отправки'],
  ['The answer cannot come before the sample was sent', 'Javob namuna yuborilgandan oldin kelishi mumkin emas', 'Ответ не может прийти раньше отправки образца'],
  ['A rejected sample cannot be sent', 'Rad etilgan namunani yuborib bo‘lmaydi', 'Отклонённый образец нельзя отправить'],
  ['This sample is already sent for the same test', 'Bu namuna shu tahlilga allaqachon yuborilgan', 'Этот образец уже отправлен на это исследование'],
  ['The result with this document is already approved', 'Bu hujjat ko‘rsatilgan natija tasdiqlangan', 'Результат с этим документом уже утверждён'],
  ['Entry of a sent sample not found', 'Yuborilgan namuna yozuvi topilmadi', 'Запись об отправке не найдена'],
  ['The answer has come or the entry is cancelled', 'Javob kelgan yoki yozuv bekor qilingan', 'Ответ уже получен или запись отменена'],
  ['Critical result not found', 'Kritik natija topilmadi', 'Критический результат не найден'],
  ['The critical result is withdrawn', 'Bu kritik natija bekor qilingan', 'Этот критический результат отменён'],
  ['The person who entered the value cannot acknowledge it', 'Qiymatni kiritgan xodim uni o‘zi qabul qila olmaydi', 'Внёсший значение не может сам его подтвердить'],
  ['Finding not found', 'Topilma topilmadi', 'Находка не найдена'],
  ['Notification not found', 'Xabar yozuvi topilmadi', 'Запись об извещении не найдена'],
  ['The finding is withdrawn', 'Bu natija bekor qilingan', 'Этот результат отозван'],
  ['Journal not found', 'Jurnal topilmadi', 'Журнал не найден'],
  ['Too many rows: choose a shorter period', 'Qatorlar juda ko‘p: qisqaroq davrni tanlang', 'Слишком много строк: выберите период короче'],
  ['A positive answer must be one of the answers', 'Musbat javob javoblar ro‘yxatida bo‘lishi kerak', 'Положительный ответ должен быть в списке ответов'],
  ['Program not found', 'O‘quv dasturi topilmadi', 'Программа обучения не найдена'],
  ['Certificate not found', 'Guvohnoma topilmadi', 'Удостоверение не найдено'],
  ['The certificate is already revoked', 'Guvohnoma allaqachon bekor qilingan', 'Удостоверение уже аннулировано'],
  ['This name is already used', 'Bu nom allaqachon ishlatilgan', 'Это название уже используется'],
  ['Assay not found', 'Tahlil usuli topilmadi', 'Методика не найдена'],
  ['Run not found', 'Seriya topilmadi', 'Постановка не найдена'],
  ['Not possible for a {0} run', 'Seriyaning hozirgi holatida mumkin emas: {0}', 'Невозможно в текущем статусе постановки: {0}'],
  ['The run has no samples', 'Seriyada namuna yo‘q', 'В постановке нет проб'],
  ['No reading yet: {0}', 'Qiymat kiritilmagan kataklar: {0}', 'Не введены значения: {0}'],
  ['Return or revoke these results first: {0}', 'Avval bu namunalar natijasini qaytaring yoki bekor qiling: {0}', 'Сначала верните или отзовите результаты проб: {0}'],
  ['The day of the run is in the future', 'Seriya kuni kelajakda bo‘lishi mumkin emas', 'Дата постановки не может быть в будущем'],
  ['Rejected samples cannot be tested: {0}', 'Rad etilgan namunalar tekshirilmaydi: {0}', 'Забракованные пробы не исследуются: {0}'],
  ['A well is used twice', 'Bitta katak ikki marta kiritilgan', 'Лунка указана дважды'],
  ['A sample is in the run twice', 'Namuna seriyaga ikki marta kiritilgan', 'Проба указана в постановке дважды'],
  ['{0}: choose a sample or a control', '{0}: namuna yoki nazoratni tanlang', '{0}: выберите пробу или контроль'],
  ['Choose an indicator that is answered in words', 'Javobi so‘z bilan beriladigan ko‘rsatkichni tanlang', 'Выберите показатель с текстовым ответом'],
  ['The indicator of an assay cannot be changed: add a new assay', 'Usulning ko‘rsatkichi o‘zgarmaydi: yangi usul qo‘shing', 'Показатель методики не меняется: добавьте новую методику'],
  ['Two controls have the same code', 'Ikki nazoratning belgisi bir xil', 'У двух контролей одинаковый код'],
  ['A lower limit is above its upper limit', 'Quyi chegara yuqori chegaradan katta', 'Нижняя граница больше верхней'],
  ['Say whether each PCR control has to be detected', 'Har bir PZR nazoratida signal bo‘lishi kerakmi, belgilang', 'Укажите для каждого контроля ПЦР, должен ли быть сигнал'],
  ['The cut-off uses a control that is not in the list', 'Chegara ro‘yxatda yo‘q nazorat bo‘yicha hisoblanyapti', 'Для порога выбран контроль, которого нет в списке'],
  ['Enter how the cut-off is worked out', 'Chegara qanday hisoblanishini kiriting', 'Укажите, как рассчитывается порог'],
  ['Enter both ends of the grey zone', 'Shubhali zonaning ikkala chegarasini kiriting', 'Укажите обе границы серой зоны'],
  ['Enter the Ct limit', 'Ct chegarasini kiriting', 'Укажите порог Ct'],
  ['Already released', 'Natija allaqachon berilgan', 'Результат уже выдан'],

  // Appointments
  ['The break is not a valid time range', 'Tanaffus vaqti noto‘g‘ri', 'Неверное время перерыва'],
  ['The working hours are not a valid time range', 'Ish vaqti noto‘g‘ri', 'Неверные часы приёма'],
  ['A past day cannot be changed', 'O‘tgan kunni o‘zgartirib bo‘lmaydi', 'Прошедший день изменить нельзя'],
  ['Booking is not switched on for this doctor', 'Bu shifokorga oldindan yozilish yoqilmagan', 'Предварительная запись к этому врачу не включена'],
  ['The doctor does not provide this service', 'Shifokor bu xizmatni ko‘rsatmaydi', 'Врач не оказывает эту услугу'],
  ['This time is taken or outside reception hours', 'Bu vaqt band yoki qabul vaqtiga to‘g‘ri kelmaydi', 'Это время занято или не входит в часы приёма'],
  ['Appointment not found', 'Yozuv topilmadi', 'Запись не найдена'],
  ['This number already has the most bookings allowed', 'Bu raqamga boshqa yozib bo‘lmaydi: ruxsat etilgan soni to‘lgan', 'На этот номер больше записать нельзя: достигнут предел'],
  ['A phone number is needed', 'Telefon raqamini kiriting', 'Укажите номер телефона'],
  ['The appointment time has not come yet', 'Qabul vaqti hali kelmagan', 'Время приёма ещё не наступило'],
  ['The appointment is already closed', 'Bu yozuv allaqachon yopilgan', 'Запись уже закрыта'],
  ['The appointment is for another day: move it to today first', 'Bemor boshqa kunga yozilgan: avval yozuvni bugunga ko‘chiring', 'Пациент записан на другой день: сначала перенесите запись на сегодня'],
  ['The appointment belongs to another patient', 'Yozuv boshqa bemorga tegishli', 'Запись принадлежит другому пациенту'],
  ['An appointment is always checked in on its own day', 'Yozilgan bemor faqat o‘z kunida rasmiylashtiriladi', 'Пациент по записи оформляется только в день записи'],

  // Refusals of the laboratory and the service packages
  ['The material is not active', 'Nazorat materiali faol emas', 'Контрольный материал не активен'],
  ['A preliminary result was issued from this report', 'Bu natija bo‘yicha dastlabki javob berilgan', 'По этому результату уже выдан предварительный ответ'],
  ['A generated result is withdrawn by revoking its report', 'Bu natijani olib tashlash uchun uning tasdig‘ini bekor qiling', 'Чтобы убрать этот результат, отзовите его утверждение'],
  ['A rejected sample has no protocol', 'Rad etilgan namunaga bayonnoma ochilmaydi', 'Для отклонённой пробы протокол не создаётся'],
  ['The sample already has a protocol', 'Bu namunaning bayonnomasi bor', 'У этой пробы уже есть протокол'],
  ['A numbered protocol cannot be deleted', 'Raqam berilgan bayonnomani o‘chirib bo‘lmaydi', 'Протокол с номером удалить нельзя'],
  ['Measured services cannot be in a package', 'O‘lchov bo‘yicha hisoblanadigan xizmatni paketga qo‘shib bo‘lmaydi', 'Услуги с измерением нельзя включить в пакет'],
  ["«{0}»: the lines must be exactly the package's services", '«{0}»: xizmatlar paketdagi ro‘yxatga aynan mos bo‘lishi kerak', '«{0}»: услуги должны точно совпадать с составом пакета'],
];

/** Status codes that appear inside messages ("Payment is CANCELLED"). */
const STATUS_WORDS: Readonly<Record<string, readonly [uz: string, ru: string]>> = {
  NEW: ['yangi', 'новая'],
  IN_REVIEW: ['ko‘rib chiqilmoqda', 'на рассмотрении'],
  PROCESSED: ['rasmiylashtirilgan', 'оформлена'],
  DRAFT: ['qoralama', 'черновик'],
  ACTIVE: ['faol', 'активен'],
  WAITING: ['kutmoqda', 'ожидает'],
  CALLED: ['chaqirilgan', 'вызван'],
  IN_PROGRESS: ['qabulda', 'на приёме'],
  COMPLETED: ['yakunlangan', 'завершён'],
  SKIPPED: ['kelmagan', 'не явился'],
  CANCELLED: ['bekor qilingan', 'отменён'],
  PAID: ['to‘langan', 'оплачен'],
  PARTIALLY_PAID: ['qisman to‘langan', 'частично оплачен'],
  UNPAID: ['to‘lanmagan', 'не оплачен'],
  REFUNDED: ['qaytarilgan', 'возвращён'],
};

const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const EXACT = new Map<string, Row>();
const PATTERNS: { re: RegExp; row: Row }[] = [];
for (const row of ROWS) {
  if (/\{\d\}/.test(row[0])) PATTERNS.push({ re: new RegExp(`^${row[0].split(/\{\d\}/).map(escapeRegExp).join('(.+?)')}$`, 's'), row });
  else EXACT.set(row[0], row);
}

/** The message in the user's language; unchanged when it has no translation (or the language is English / Turkish). */
export const translateError = (lang: Lang, message: string): string => {
  if (lang === 'en' || lang === 'tr') return message;
  // Uzbek Cyrillic users get the Latin text: still their language, unlike English.
  const index = lang === 'ru' ? 1 : 0;
  const exact = EXACT.get(message);
  if (exact) return exact[index + 1];
  for (const { re, row } of PATTERNS) {
    const match = re.exec(message);
    if (!match) continue;
    const args = match.slice(1).map((a) => STATUS_WORDS[a]?.[index] ?? a);
    return row[index + 1].replace(/\{(\d)\}/g, (_, i: string) => args[Number(i)] ?? '');
  }
  return message;
};
