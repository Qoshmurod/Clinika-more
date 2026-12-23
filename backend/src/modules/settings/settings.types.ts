export interface WorkingHours {
  start: string;
  end: string;
}

/** Thin contact strip shown at the top of every staff page (spec §9). */
export interface ContactPanel {
  enabled: boolean;
  telegram: string;
  instagram: string;
  phone: string;
  text: string;
}

export interface SystemSettings {
  hospitalName: string;
  phone: string;
  address: string;
  logo: string | null;
  receiptHeader: string;
  receiptFooter: string;
  currency: string;
  timezone: string;
  workingHours: WorkingHours;
  voiceAnnouncements: boolean;
  announcementLanguage: 'uz' | 'ru' | 'en' | 'tr';
  /** Clinic stamp image (data URL) printed on contract PDFs and shown on the verification page. */
  stamp: string | null;
  /** General terms printed in section 4 of contract PDFs (one clause per line). */
  contractTerms: string;
  contactPanel: ContactPanel;
  /** Staff sessions end after this many minutes without user activity; 0 = never. */
  idleTimeoutMinutes: number;
  /** Days a paid receipt stays valid: its unfinished tickets can be moved to today until payment day + this. */
  receiptValidityDays: number;
  /**
   * The Telegram bot also looks patients up by typed last name + first name + birth year. A result still opens only when
   * the clinic's phone number of the patient is the chat's own number shared through Telegram; a typed number is never
   * accepted. Off: only the "share my number" button works.
   */
  telegramSearchEnabled: boolean;
  /**
   * Uploaded result files (PDF / photo) wait for the lab head's approval before the bot sends them. Structured results
   * always need approval. Off by default, so uploads keep working as before.
   */
  labUploadsNeedApproval: boolean;
  /** Equipment verification / service alerts start this many days before the due date. */
  equipmentAlertDays: number;
  /** The patient bot asks for a 1-5 rating after delivering a result (at most once a day per chat). */
  feedbackEnabled: boolean;
  /**
   * A lab result of a visit is printed / downloaded and sent by the bot only when the visit is paid (or billed to a
   * contract). Results uploaded before this rule existed stay as they were.
   */
  resultsRequirePayment: boolean;
  /** Instant Telegram message (security chat) on a refund, cancel, delete or price cut of a payment, and on a result revoke or delete. */
  suspiciousActionAlerts: boolean;
  /** The security chat is told about a critical result: visit number and a link, no name, test or value. */
  criticalResultTelegram: boolean;
  /** An entry of the disposal log has to be confirmed by a second person. */
  disposalNeedsConfirmation: boolean;
  /** Analyzer reconciliation: runs not covered by registered tests that are still tolerated per day (0 = any gap alerts). */
  analyzerGapTolerance: number;
  /** Stock count: a shortage above this share of the system stock (percent) alerts the security chat. */
  inventoryGapAlertPercent: number;
  /**
   * Two-person reagent control: stock corrections only through a confirmed inventory count, write-offs only with an
   * approver, and no manual "used" movements for reagents that have a consumption norm.
   */
  reagentTwoPersonControl: boolean;
  /** SMS "your result is ready" to patients the Telegram bot did not reach. Works only while SMS is configured. */
  smsResultReady: boolean;
  /** {clinic} and {phone} are filled in. It must not name the test or the result. Empty = the default text. */
  smsResultText: string;
  /** SMS reminder a day before a booked visit. */
  smsAppointmentReminder: boolean;
  /** {clinic}, {phone}, {date} and {time} are filled in. Empty = the default text. */
  smsReminderText: string;
  /** Accreditation certificate of the laboratory, printed on test protocols. Empty = not printed. */
  labAccreditation: string;
  /** Clinic details printed on organization contract documents (acts, invoices, reconciliation acts). */
  requisites: ClinicRequisites;
}

export interface ClinicRequisites {
  /** Full legal name, e.g. «... SEO va JS Muborak bo‘limi». Empty = hospitalName. */
  legalName: string;
  /** STIR (taxpayer number). */
  taxId: string;
  bankName: string;
  bankAccount: string;
  bankMfo: string;
  oked: string;
  directorName: string;
  accountantName: string;
  /** VAT rate included in the prices (0 = no VAT, printed as "QQSsiz"). */
  vatPercent: number;
}

export type PublicSettings = Pick<
  SystemSettings,
  'hospitalName' | 'logo' | 'phone' | 'address' | 'currency' | 'timezone' | 'voiceAnnouncements' | 'announcementLanguage' | 'idleTimeoutMinutes'
>;

/** Sample wording only — the clinic's lawyer should replace it in Settings. */
const DEFAULT_CONTRACT_TERMS = [
  '1. Klinika shartnomada ko‘rsatilgan tibbiy xizmatlarni belgilangan muddatda va sifatli ko‘rsatish majburiyatini oladi.',
  '2. Bemor to‘lov shartlariga rioya qiladi va qabulga belgilangan vaqtda keladi.',
  '3. Shartnoma bekor qilinganda foydalanilmagan xizmatlar uchun to‘langan mablag‘ klinika qoidalariga muvofiq qaytariladi.',
  '4. Shartnoma imzolangan va faollashtirilgan kundan boshlab kuchga kiradi.',
].join('\n');

export const DEFAULT_SETTINGS: SystemSettings = {
  hospitalName: 'Shifo Med Markazi',
  phone: '+998 71 200 00 00',
  address: "Toshkent sh., Chilonzor tumani, Bunyodkor ko'chasi 1",
  logo: null,
  receiptHeader: 'Shifo Med — sog‘lig‘ingiz biz uchun muhim',
  receiptFooter: 'Xaridingiz uchun rahmat! Sog‘ bo‘ling!',
  currency: 'UZS',
  timezone: 'Asia/Tashkent',
  workingHours: { start: '08:00', end: '18:00' },
  voiceAnnouncements: true,
  announcementLanguage: 'uz',
  stamp: null,
  contractTerms: DEFAULT_CONTRACT_TERMS,
  contactPanel: { enabled: false, telegram: '', instagram: '', phone: '', text: '' },
  idleTimeoutMinutes: 30,
  receiptValidityDays: 7,
  telegramSearchEnabled: true,
  labUploadsNeedApproval: false,
  equipmentAlertDays: 30,
  feedbackEnabled: true,
  resultsRequirePayment: true,
  suspiciousActionAlerts: true,
  criticalResultTelegram: true,
  disposalNeedsConfirmation: false,
  analyzerGapTolerance: 0,
  inventoryGapAlertPercent: 2,
  reagentTwoPersonControl: true,
  smsResultReady: true,
  smsResultText: '{clinic}: natijangiz tayyor. Klinikadan olishingiz mumkin. Tel: {phone}',
  smsAppointmentReminder: true,
  smsReminderText: '{clinic}: siz {date} kuni soat {time} ga yozilgansiz. Kela olmasangiz, xabar bering: {phone}',
  labAccreditation: '',
  requisites: { legalName: '', taxId: '', bankName: '', bankAccount: '', bankMfo: '', oked: '', directorName: '', accountantName: '', vatPercent: 0 },
};

export const SETTING_KEYS = Object.keys(DEFAULT_SETTINGS) as (keyof SystemSettings)[];
