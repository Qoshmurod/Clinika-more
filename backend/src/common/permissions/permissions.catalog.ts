/**
 * The fixed permission catalog (spec §3.2). The audit log has no code: it is a super admin's only (`@Roles(SUPER_ADMIN)`). Codes live in code, not in a table: the database stores them
 * as varchar and every read is filtered through this list. The frontend reads it from `GET /permissions/catalog`.
 */
export const PERMISSION_SECTIONS = [
  'cashDesk',
  'reports',
  'dayClose',
  'patients',
  'medicalRecords',
  'reception',
  'servicesDoctors',
  'staff',
  'contracts',
  'guaranteeLetters',
  'labResults',
  'reagents',
  'equipment',
  'control',
  'hygieneTraining',
  'system',
  'website',
] as const;
export type PermissionSection = (typeof PERMISSION_SECTIONS)[number];

export const PERMISSION_CODES = [
  'PAYMENTS_VIEW',
  'PAYMENTS_VIEW_ALL',
  'PAYMENTS_CREATE',
  'PAYMENTS_EDIT',
  'PAYMENTS_DELETE',
  'PAYMENT_VALIDITY_SET',
  'PAYMENTS_BACKDATE',
  'REPORTS_DAILY',
  'REPORTS_MONTHLY',
  'REPORTS_YEARLY',
  'REPORTS_EXPORT',
  'FEEDBACK_VIEW',
  'DAY_CLOSE',
  'DAY_REOPEN',
  'PATIENTS_VIEW',
  'PATIENTS_CREATE',
  'PATIENTS_NAME_EDIT',
  'PATIENTS_DELETE',
  'PATIENTS_IMPORT',
  'MEDICAL_RECORDS_VIEW',
  'MEDICAL_RECORDS_VIEW_ALL',
  'MEDICAL_TEMPLATES_MANAGE',
  'APPOINTMENTS_VIEW',
  'APPOINTMENTS_MANAGE',
  'QUEUE_RESTORE',
  'SERVICES_VIEW',
  'SERVICES_MANAGE',
  'DOCTORS_VIEW',
  'DOCTORS_MANAGE',
  'STAFF_VIEW',
  'STAFF_MANAGE',
  'CONTRACTS_VIEW',
  'CONTRACTS_MANAGE',
  'GUARANTEE_LETTERS_VIEW',
  'GUARANTEE_LETTERS_UPLOAD',
  'SYSTEM_UPDATE',
  'LAB_RESULTS_VIEW',
  'LAB_RESULTS_MANAGE',
  'SAMPLES_VIEW',
  'SAMPLES_MANAGE',
  'LAB_DISPOSALS_ENTER',
  'LAB_REFERRALS_MANAGE',
  'LAB_TESTS_MANAGE',
  'LAB_REPORTS_ENTER',
  'LAB_REPORTS_APPROVE',
  'LAB_CRITICAL_ACKNOWLEDGE',
  'LAB_FINDINGS_MANAGE',
  'LAB_JOURNALS_VIEW',
  'REAGENTS_VIEW',
  'REAGENTS_STOCK',
  'REAGENTS_MANAGE',
  'EQUIPMENT_VIEW',
  'EQUIPMENT_MANAGE',
  'TEMPERATURE_ENTER',
  'QC_ENTER',
  'QC_MANAGE',
  'ANALYZER_COUNTS_ENTER',
  'CONTROL_REPORTS_VIEW',
  'REAGENT_NORMS_MANAGE',
  'INVENTORY_COUNT',
  'REAGENT_WRITEOFF_APPROVE',
  'CONTROL_RUNS_ENTER',
  'HYGIENE_TRAINING_MANAGE',
  'HYGIENE_TRAINING_APPROVE',
  'WEBSITE_MANAGE',
  'WEBSITE_SETTINGS',
] as const;
export type PermissionCode = (typeof PERMISSION_CODES)[number];

export interface PermissionDefinition {
  code: PermissionCode;
  section: PermissionSection;
  labelUz: string;
  labelRu: string;
  labelEn: string;
  labelTr: string;
}

const CODE_SET: ReadonlySet<string> = new Set(PERMISSION_CODES);

export const isPermissionCode = (value: string): value is PermissionCode => CODE_SET.has(value);

/** Catalog order, no duplicates, unknown codes dropped — the one normal form for stored code lists. */
export const inCatalogOrder = (codes: Iterable<string>): PermissionCode[] => {
  const wanted = new Set(codes);
  return PERMISSION_CODES.filter((code) => wanted.has(code));
};

/** Catalog order = PERMISSION_CODES order. */
export const PERMISSIONS: readonly PermissionDefinition[] = [
  { code: 'PAYMENTS_VIEW', section: 'cashDesk', labelUz: 'To‘lovlarni ko‘rish', labelRu: 'Просмотр платежей', labelEn: 'View payments', labelTr: 'Ödemeleri görüntüleme' },
  { code: 'PAYMENTS_VIEW_ALL', section: 'cashDesk', labelUz: 'Barcha bo‘limlar to‘lovlarini ko‘rish', labelRu: 'Просмотр платежей всех отделений', labelEn: 'View payments of all departments', labelTr: 'Tüm bölümlerin ödemelerini görüntüleme' },
  { code: 'PAYMENTS_CREATE', section: 'cashDesk', labelUz: 'To‘lov qabul qilish', labelRu: 'Приём платежей', labelEn: 'Accept payments', labelTr: 'Ödeme alma' },
  { code: 'PAYMENTS_EDIT', section: 'cashDesk', labelUz: 'To‘lovni tahrirlash va qaytarish', labelRu: 'Редактирование и возврат платежей', labelEn: 'Edit and refund payments', labelTr: 'Ödeme düzenleme ve iade' },
  { code: 'PAYMENTS_DELETE', section: 'cashDesk', labelUz: 'To‘lovni o‘chirish', labelRu: 'Удаление платежей', labelEn: 'Delete payments', labelTr: 'Ödeme silme' },
  { code: 'PAYMENT_VALIDITY_SET', section: 'cashDesk', labelUz: 'Chek amal qilish muddatini belgilash', labelRu: 'Установка срока действия чека', labelEn: 'Set receipt validity period', labelTr: 'Fiş geçerlilik süresini belirleme' },
  { code: 'PAYMENTS_BACKDATE', section: 'cashDesk', labelUz: 'O‘tgan kunga to‘lov kiritish', labelRu: 'Ввод платежа задним числом', labelEn: 'Enter a payment for an earlier day', labelTr: 'Önceki bir güne ödeme girme' },
  { code: 'REPORTS_DAILY', section: 'reports', labelUz: 'Kunlik hisobotlar', labelRu: 'Ежедневные отчёты', labelEn: 'Daily reports', labelTr: 'Günlük raporlar' },
  { code: 'REPORTS_MONTHLY', section: 'reports', labelUz: 'Oylik hisobotlar', labelRu: 'Ежемесячные отчёты', labelEn: 'Monthly reports', labelTr: 'Aylık raporlar' },
  { code: 'REPORTS_YEARLY', section: 'reports', labelUz: 'Yillik hisobotlar', labelRu: 'Годовые отчёты', labelEn: 'Yearly reports', labelTr: 'Yıllık raporlar' },
  { code: 'REPORTS_EXPORT', section: 'reports', labelUz: 'Hisobotlarni eksport qilish', labelRu: 'Экспорт отчётов', labelEn: 'Export reports', labelTr: 'Raporları dışa aktarma' },
  { code: 'FEEDBACK_VIEW', section: 'reports', labelUz: 'Bemorlar bahosi va fikrlarini ko‘rish', labelRu: 'Просмотр оценок и отзывов пациентов', labelEn: 'View patient ratings and comments', labelTr: 'Hasta puanlarını ve yorumlarını görüntüleme' },
  { code: 'DAY_CLOSE', section: 'dayClose', labelUz: 'Kunni yopish', labelRu: 'Закрытие дня', labelEn: 'Close the day', labelTr: 'Gün kapanışı yapma' },
  { code: 'DAY_REOPEN', section: 'dayClose', labelUz: 'Yopilgan kunni qayta ochish', labelRu: 'Повторное открытие закрытого дня', labelEn: 'Reopen a closed day', labelTr: 'Kapatılan günü yeniden açma' },
  { code: 'PATIENTS_VIEW', section: 'patients', labelUz: 'Bemorlarni ko‘rish', labelRu: 'Просмотр пациентов', labelEn: 'View patients', labelTr: 'Hastaları görüntüleme' },
  { code: 'PATIENTS_CREATE', section: 'patients', labelUz: 'Bemor qo‘shish', labelRu: 'Добавление пациентов', labelEn: 'Add patients', labelTr: 'Hasta ekleme' },
  { code: 'PATIENTS_NAME_EDIT', section: 'patients', labelUz: 'Bemor ma’lumotlarini tahrirlash', labelRu: 'Редактирование данных пациента', labelEn: 'Edit patient details', labelTr: 'Hasta bilgilerini düzenleme' },
  { code: 'PATIENTS_DELETE', section: 'patients', labelUz: 'Bemorni o‘chirish', labelRu: 'Удаление пациентов', labelEn: 'Delete patients', labelTr: 'Hasta silme' },
  { code: 'PATIENTS_IMPORT', section: 'patients', labelUz: 'Bemorlarni import qilish', labelRu: 'Импорт пациентов', labelEn: 'Import patients', labelTr: 'Hastaları içe aktarma' },
  { code: 'MEDICAL_RECORDS_VIEW', section: 'medicalRecords', labelUz: 'O‘z bo‘limi tibbiy yozuvlarini ko‘rish', labelRu: 'Просмотр медицинских записей своего отделения', labelEn: 'View medical records of own departments', labelTr: 'Kendi bölümünün tıbbi kayıtlarını görüntüleme' },
  { code: 'MEDICAL_RECORDS_VIEW_ALL', section: 'medicalRecords', labelUz: 'Barcha bo‘limlar tibbiy yozuvlarini ko‘rish', labelRu: 'Просмотр медицинских записей всех отделений', labelEn: 'View medical records of all departments', labelTr: 'Tüm bölümlerin tıbbi kayıtlarını görüntüleme' },
  { code: 'MEDICAL_TEMPLATES_MANAGE', section: 'medicalRecords', labelUz: 'Ko‘rik yozuvi shablonlarini boshqarish', labelRu: 'Управление шаблонами записей приёма', labelEn: 'Manage visit note templates', labelTr: 'Muayene notu şablonlarını yönetme' },
  { code: 'APPOINTMENTS_VIEW', section: 'reception', labelUz: 'Navbat, qabulga yozilish va kiosk so‘rovlarini ko‘rish', labelRu: 'Просмотр очереди, записи на приём и заявок киоска', labelEn: 'View the queue, appointments and kiosk requests', labelTr: 'Sırayı, randevuları ve kiosk taleplerini görüntüleme' },
  { code: 'APPOINTMENTS_MANAGE', section: 'reception', labelUz: 'Navbat va qabulga yozilishni boshqarish', labelRu: 'Управление очередью и записью на приём', labelEn: 'Manage the queue and appointments', labelTr: 'Sırayı ve randevuları yönetme' },
  { code: 'QUEUE_RESTORE', section: 'reception', labelUz: 'Bekor qilingan talonni tiklash', labelRu: 'Возврат отменённого талона', labelEn: 'Restore a cancelled ticket', labelTr: 'İptal edilen fişi geri alma' },
  { code: 'SERVICES_VIEW', section: 'servicesDoctors', labelUz: 'Xizmatlarni ko‘rish', labelRu: 'Просмотр услуг', labelEn: 'View services', labelTr: 'Hizmetleri görüntüleme' },
  { code: 'SERVICES_MANAGE', section: 'servicesDoctors', labelUz: 'Xizmat va bo‘limlarni boshqarish', labelRu: 'Управление услугами и отделениями', labelEn: 'Manage services and departments', labelTr: 'Hizmetleri ve bölümleri yönetme' },
  { code: 'DOCTORS_VIEW', section: 'servicesDoctors', labelUz: 'Shifokorlarni ko‘rish', labelRu: 'Просмотр врачей', labelEn: 'View doctors', labelTr: 'Doktorları görüntüleme' },
  { code: 'DOCTORS_MANAGE', section: 'servicesDoctors', labelUz: 'Shifokorlarni boshqarish', labelRu: 'Управление врачами', labelEn: 'Manage doctors', labelTr: 'Doktorları yönetme' },
  { code: 'STAFF_VIEW', section: 'staff', labelUz: 'Xodimlarni ko‘rish', labelRu: 'Просмотр сотрудников', labelEn: 'View staff', labelTr: 'Personeli görüntüleme' },
  { code: 'STAFF_MANAGE', section: 'staff', labelUz: 'Xodimlarni boshqarish', labelRu: 'Управление сотрудниками', labelEn: 'Manage staff', labelTr: 'Personeli yönetme' },
  { code: 'CONTRACTS_VIEW', section: 'contracts', labelUz: 'Tashkilot shartnomalarini ko‘rish', labelRu: 'Просмотр договоров организаций', labelEn: 'View organization contracts', labelTr: 'Kurum sözleşmelerini görüntüleme' },
  { code: 'CONTRACTS_MANAGE', section: 'contracts', labelUz: 'Tashkilot shartnomalarini boshqarish', labelRu: 'Управление договорами организаций', labelEn: 'Manage organization contracts', labelTr: 'Kurum sözleşmelerini yönetme' },
  { code: 'GUARANTEE_LETTERS_VIEW', section: 'guaranteeLetters', labelUz: 'Kafolat xatlarini ko‘rish', labelRu: 'Просмотр гарантийных писем', labelEn: 'View guarantee letters', labelTr: 'Teminat mektuplarını görüntüleme' },
  { code: 'GUARANTEE_LETTERS_UPLOAD', section: 'guaranteeLetters', labelUz: 'Kafolat xatlarini yuklash', labelRu: 'Загрузка гарантийных писем', labelEn: 'Upload guarantee letters', labelTr: 'Teminat mektubu yükleme' },
  { code: 'SYSTEM_UPDATE', section: 'system', labelUz: 'Tizimni yangilash', labelRu: 'Обновление системы', labelEn: 'Update the system', labelTr: 'Sistemi güncelleme' },
  { code: 'LAB_RESULTS_VIEW', section: 'labResults', labelUz: 'Tahlil natijalarini ko‘rish', labelRu: 'Просмотр результатов анализов', labelEn: 'View lab results', labelTr: 'Tahlil sonuçlarını görüntüleme' },
  { code: 'LAB_RESULTS_MANAGE', section: 'labResults', labelUz: 'Tahlil natijalarini yuklash va o‘chirish', labelRu: 'Загрузка и удаление результатов анализов', labelEn: 'Upload and delete lab results', labelTr: 'Tahlil sonuçlarını yükleme ve silme' },
  { code: 'SAMPLES_VIEW', section: 'labResults', labelUz: 'Namunalarni ko‘rish', labelRu: 'Просмотр образцов', labelEn: 'View samples', labelTr: 'Numuneleri görüntüleme' },
  { code: 'SAMPLES_MANAGE', section: 'labResults', labelUz: 'Namuna qabul qilish va holatini o‘zgartirish', labelRu: 'Приём образцов и смена статуса', labelEn: 'Receive samples and change their status', labelTr: 'Numune kabulü ve durum değiştirme' },
  { code: 'LAB_DISPOSALS_ENTER', section: 'labResults', labelUz: 'Namuna va kulturalarni yo‘q qilish jurnalini yuritish', labelRu: 'Ведение журнала уничтожения образцов и культур', labelEn: 'Keep the disposal log of samples and cultures', labelTr: 'Numune ve kültür imha defterini tutma' },
  { code: 'LAB_REFERRALS_MANAGE', section: 'labResults', labelUz: 'Namunani boshqa laboratoriyaga yuborish', labelRu: 'Отправка образцов в другую лабораторию', labelEn: 'Send samples to another laboratory', labelTr: 'Numuneleri başka laboratuvara gönderme' },
  { code: 'LAB_TESTS_MANAGE', section: 'labResults', labelUz: 'Tahlil ko‘rsatkichlari va me’yorlarini boshqarish', labelRu: 'Справочник показателей и норм', labelEn: 'Manage test indicators and reference ranges', labelTr: 'Test göstergeleri ve referans aralıklarını yönetme' },
  { code: 'LAB_REPORTS_ENTER', section: 'labResults', labelUz: 'Tahlil natijasi qiymatlarini kiritish', labelRu: 'Ввод значений результатов анализов', labelEn: 'Enter lab result values', labelTr: 'Tahlil sonuç değerlerini girme' },
  { code: 'LAB_REPORTS_APPROVE', section: 'labResults', labelUz: 'Tahlil natijasini tasdiqlash (laboratoriya mudiri)', labelRu: 'Утверждение результатов (заведующий лабораторией)', labelEn: 'Approve lab results (lab head)', labelTr: 'Tahlil sonuçlarını onaylama (laboratuvar sorumlusu)' },
  { code: 'LAB_CRITICAL_ACKNOWLEDGE', section: 'labResults', labelUz: 'Kritik natijalar haqida xabar olish va qabul qilish', labelRu: 'Получение и подтверждение критических результатов', labelEn: 'Receive and acknowledge critical results', labelTr: 'Kritik sonuçları alma ve onaylama' },
  { code: 'LAB_FINDINGS_MANAGE', section: 'labResults', labelUz: 'Musbat topilmalar va ular haqidagi xabarlar', labelRu: 'Положительные находки и извещения о них', labelEn: 'Positive findings and their notifications', labelTr: 'Pozitif bulgular ve bildirimleri' },
  { code: 'LAB_JOURNALS_VIEW', section: 'labResults', labelUz: 'Laboratoriya jurnallari va davriy hisobotlar', labelRu: 'Лабораторные журналы и периодические отчёты', labelEn: 'Laboratory journals and periodic reports', labelTr: 'Laboratuvar defterleri ve dönemsel raporlar' },
  { code: 'REAGENTS_VIEW', section: 'reagents', labelUz: 'Reagent omborini ko‘rish', labelRu: 'Просмотр склада реагентов', labelEn: 'View reagent stock', labelTr: 'Reaktif stoğunu görüntüleme' },
  { code: 'REAGENTS_STOCK', section: 'reagents', labelUz: 'Reagent kirim va chiqimini yozish', labelRu: 'Приход и расход реагентов', labelEn: 'Record reagent receipts and usage', labelTr: 'Reaktif giriş ve çıkışlarını kaydetme' },
  { code: 'REAGENTS_MANAGE', section: 'reagents', labelUz: 'Reagentlar ro‘yxatini boshqarish', labelRu: 'Управление списком реагентов', labelEn: 'Manage the reagent list', labelTr: 'Reaktif listesini yönetme' },
  { code: 'EQUIPMENT_VIEW', section: 'equipment', labelUz: 'Uskunalar va sifat nazoratini ko‘rish', labelRu: 'Просмотр оборудования и контроля качества', labelEn: 'View equipment and quality control', labelTr: 'Cihazları ve kalite kontrolü görüntüleme' },
  { code: 'EQUIPMENT_MANAGE', section: 'equipment', labelUz: 'Uskunalar va ularning tekshiruvlarini boshqarish', labelRu: 'Управление оборудованием и поверками', labelEn: 'Manage equipment and verifications', labelTr: 'Cihazları ve kalibrasyonları yönetme' },
  { code: 'TEMPERATURE_ENTER', section: 'equipment', labelUz: 'Harorat jurnalini to‘ldirish', labelRu: 'Ведение журнала температуры', labelEn: 'Keep the temperature log', labelTr: 'Sıcaklık defterini doldurma' },
  { code: 'QC_ENTER', section: 'equipment', labelUz: 'Nazorat namunasi natijalarini kiritish', labelRu: 'Ввод результатов контрольных образцов', labelEn: 'Enter control sample results', labelTr: 'Kontrol numunesi sonuçlarını girme' },
  { code: 'QC_MANAGE', section: 'equipment', labelUz: 'Nazorat materiallarini boshqarish', labelRu: 'Управление контрольными материалами', labelEn: 'Manage control materials', labelTr: 'Kontrol materyallerini yönetme' },
  { code: 'ANALYZER_COUNTS_ENTER', section: 'control', labelUz: 'Analizator hisoblagichini kiritish', labelRu: 'Ввод счётчика анализатора', labelEn: 'Enter analyzer counters', labelTr: 'Analizör sayacını girme' },
  { code: 'CONTROL_REPORTS_VIEW', section: 'control', labelUz: 'Nazorat hisobotlari: analizator va reagent solishtiruvi', labelRu: 'Контрольные отчёты: анализаторы и расход реагентов', labelEn: 'Control reports: analyzers and reagent use', labelTr: 'Kontrol raporları: analizörler ve reaktif kullanımı' },
  { code: 'REAGENT_NORMS_MANAGE', section: 'control', labelUz: 'Tahlillar uchun reagent sarfi me’yorini belgilash', labelRu: 'Нормы расхода реагентов на анализ', labelEn: 'Set reagent use per test', labelTr: 'Test başına reaktif kullanım normunu belirleme' },
  { code: 'INVENTORY_COUNT', section: 'control', labelUz: 'Inventarizatsiya: sanash va tasdiqlash', labelRu: 'Инвентаризация: пересчёт и подтверждение', labelEn: 'Stock counts: count and confirm', labelTr: 'Sayım: sayma ve onaylama' },
  { code: 'REAGENT_WRITEOFF_APPROVE', section: 'control', labelUz: 'Reagentni hisobdan chiqarishni tasdiqlash', labelRu: 'Подтверждение списания реагентов', labelEn: 'Approve reagent write-offs', labelTr: 'Reaktif imha kaydını onaylama' },
  { code: 'CONTROL_RUNS_ENTER', section: 'control', labelUz: 'Nazorat (kontrol) o‘lchovlarini kiritish', labelRu: 'Ввод контрольных постановок', labelEn: 'Enter control (QC) runs', labelTr: 'Kontrol çalışmalarını girme' },
  { code: 'HYGIENE_TRAINING_MANAGE', section: 'hygieneTraining', labelUz: 'Sanitariya minimumi: guruh va test natijalarini kiritish', labelRu: 'Санитарный минимум: группы и результаты тестов', labelEn: 'Hygiene training: enter groups and test results', labelTr: 'Hijyen eğitimi: grup ve test sonuçlarını girme' },
  { code: 'HYGIENE_TRAINING_APPROVE', section: 'hygieneTraining', labelUz: 'Sanitariya minimumi: tasdiqlash, guvohnoma va dasturlar', labelRu: 'Санитарный минимум: утверждение, удостоверения и программы', labelEn: 'Hygiene training: approval, certificates and programs', labelTr: 'Hijyen eğitimi: onay, sertifika ve programlar' },
  { code: 'WEBSITE_MANAGE', section: 'website', labelUz: 'Veb-sayt: yangiliklar va matnlar', labelRu: 'Веб-сайт: новости и тексты', labelEn: 'Website: news and texts', labelTr: 'Web sitesi: haberler ve metinler' },
  { code: 'WEBSITE_SETTINGS', section: 'website', labelUz: 'Veb-sayt: sozlamalar (yoqish/o‘chirish, manzil)', labelRu: 'Веб-сайт: настройки (вкл/выкл, адрес)', labelEn: 'Website: settings (on/off, address)', labelTr: 'Web sitesi: ayarlar (aç/kapat, adres)' },
];

/** Today's registrar abilities + read access to organisation contracts and guarantee letters (spec §3.9). */
export const REGISTRAR_PRESET: PermissionCode[] = [
  'PAYMENTS_VIEW',
  'PAYMENTS_VIEW_ALL',
  'PAYMENTS_CREATE',
  'PATIENTS_VIEW',
  'PATIENTS_CREATE',
  'PATIENTS_NAME_EDIT',
  'APPOINTMENTS_VIEW',
  'APPOINTMENTS_MANAGE',
  'SERVICES_VIEW',
  'DOCTORS_VIEW',
  'CONTRACTS_VIEW',
  'GUARANTEE_LETTERS_VIEW',
];

export interface PresetRole {
  name: string;
  description: string;
  permissions: readonly PermissionCode[];
}

/** Created by the RolesPermissions migration, or by the seed into an empty `roles` table (never recreated once deleted / renamed). */
export const PRESET_ROLES: readonly PresetRole[] = [
  { name: 'Administrator', description: 'Barcha ruxsatlar', permissions: PERMISSION_CODES },
  { name: 'Registrator', description: 'Registratura: kassa, bemorlar, navbat', permissions: REGISTRAR_PRESET },
];
