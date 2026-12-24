# Telegram botlar

Dasturda uchta bot bor. Uchalasi ham shu backend ichida ishlaydi, alohida server yoki webhook kerak emas. Token yozilmagan bot o‘chiq turadi, qolgan dastur ishlayveradi.

| Bot | Kim uchun | O‘zgaruvchi | Kod |
|---|---|---|---|
| Bemorlar boti | Bemorlar | `TELEGRAM_BOT_TOKEN` | `backend/src/modules/patient-bot` |
| Xodimlar boti | Shifokor, laboratoriya, administrator, rahbar | `STAFF_BOT_TOKEN` | `backend/src/modules/staff-bot` |
| Ogohlantirish boti | Super administrator va texnik xodim | `SECURITY_TELEGRAM_BOT_TOKEN`, `SECURITY_TELEGRAM_CHAT_ID` | `backend/src/common/alert-bot`, `deploy/monitor.sh` |

Har bir bot uchun **alohida token** oling. Bitta tokenni ikki botga yozsangiz, ular bir-birining xabarlarini tortib oladi.

## Token olish

1. Telegram’da [@BotFather](https://t.me/BotFather) ni oching va `/newbot` yuboring.
2. Bot nomini, keyin `bot` bilan tugaydigan username’ni yozing. Masalan: `klinika_bemor_bot`, `klinika_xodim_bot`, `klinika_xabar_bot`.
3. BotFather bergan tokenni serverdagi `.env.production` ga yozing. Tokenni hech kimga yubormang va repoga qo‘shmang.
4. Shu ishni har bir bot uchun takrorlang, keyin backend’ni qayta ishga tushiring.
5. **Sozlamalar → Telegram botlar** bo‘limida bemorlar va xodimlar boti «ishlayapti» deb turishi kerak.

Server `api.telegram.org` ga HTTPS orqali chiqa olishi kifoya. Token sizib chiqsa, BotFather’da `/revoke` qiling va yangisini yozing.

## Bemorlar boti

Bemor uni chekdagi QR-kod orqali ochadi va «Raqamni yuborish» bilan o‘z Telegram raqamini tasdiqlaydi.

- Tahlil natijasi tayyor bo‘lsa, fayl o‘zi keladi. Eski natijalarni ham ochish mumkin.
- 🎫 **Navbatim:** bugungi talon raqami, xona va oldinda nechta odam borligi. Shifokor chaqirsa, bot xabar yuboradi.
- Shifokorga yozilish: filial, shifokor va vaqt. Bir kun oldin eslatma keladi, yozuvni bekor qilish mumkin.
- 🏥 **Manzil va telefon:** filiallar ro‘yxati.
- Tashrif to‘langandan keyin kutib turgan natija ham yuboriladi. Bemor xizmatga baho va izoh qoldira oladi.

Til: o‘zbekcha va ruscha. Natija faqat klinikadagi telefon raqami tasdiqlangan raqam bilan bir xil bo‘lganda ochiladi.

## Xodimlar boti

Xodim uni o‘zi ulaydi: **Profil → Xavfsizlik → Telegram botni ulash → Telegramda ochish → Start**. Havola 10 daqiqa amal qiladi va bir marta ishlaydi.

| Bo‘lim | Kimga ko‘rinadi |
|---|---|
| 🎫 Navbatim: kutayotganlar soni va talon raqamlari | Shifokor |
| 📅 Yozilganlar: bugun va ertaga, vaqtlari | Shifokor |
| 📊 Bugungi hisobot: bemorlar, tushum, qaytarilgan pul, qarz; bosh ofisga filiallar bo‘yicha | `REPORTS_DAILY` |
| 🧪 Laboratoriya: qabul qilinmagan kritik natijalar, tasdiq kutayotganlar | Natija kiritadigan yoki tasdiqlaydigan xodim |
| 📦 Kam qolgan reagentlar | Ombor ruxsati borlar |

O‘zi keladigan xabarlar:

- 🚨 kritik natija chiqqanda: uni qabul qiladigan xodimga va bemorning shifokoriga;
- 🌙 ish kuni tugagach, kun yakuni hisoboti: `REPORTS_DAILY` ruxsati borlarga.

Xavfsizlik:

- Bemorning ismi, telefoni va natijasi botga yuborilmaydi. Faqat raqamlar va dasturga havola boradi.
- Ruxsat har bosishda qayta tekshiriladi. Rol o‘zgarsa, menyu ham o‘zgaradi.
- Parol almashsa, xodim deaktivatsiya qilinsa yoki barcha seanslar yopilsa, bot uziladi. Qayta ulash kerak bo‘ladi.
- Ulash va uzish audit logga yoziladi.

## Ogohlantirish boti

Bu bot faqat xabar yuboradi, buyruq qabul qilmaydi.

- Super administratorning kirish kodi (ilova ulanmagan bo‘lsa) va shubhali kirishlar.
- Tashkilot shartnomasi limiti, kam qolgan yoki muddati tugayotgan reagentlar, uskuna qiyoslash muddati, sifat nazorati og‘ishi va past baholar.
- Server holati: zaxira olinmadi, disk to‘ldi, dastur javob bermayapti; tuzalganda ✅.

Sozlash:

1. Botni yarating va unga (yoki u qo‘shilgan yopiq guruhga) bitta xabar yozing.
2. Chat raqamini oling: `curl "https://api.telegram.org/bot<TOKEN>/getUpdates"` javobidagi `chat.id`. Guruhniki manfiy son bo‘ladi.
3. Ikkala qiymatni `.env.production` ga yozing: `SECURITY_TELEGRAM_BOT_TOKEN`, `SECURITY_TELEGRAM_CHAT_ID`.

Bu chatga kirish kodi keladi, shuning uchun guruhga faqat super administratorlarni qo‘shing.

## Muammo bo‘lsa

| Holat | Sabab |
|---|---|
| Sozlamalarda «o‘chiq» | Token yozilmagan yoki backend qayta ishga tushirilmagan |
| «Telegramga ulanmoqda…» uzoq turadi | Server `api.telegram.org` ga chiqa olmayapti |
| Logda `409` | Shu token bilan boshqa jarayon ham ishlayapti (masalan, sinov serveri). Unga alohida token bering |
| Xodimga «Bu bot faqat xodimlar uchun» chiqadi | Hisob ulanmagan yoki havola eskirgan, profildan yangisini oling |
