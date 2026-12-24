/**
 * API types — mirror of docs/api.md (source of truth for backend ↔ frontend contract).
 */

export interface PageMeta {
  page: number
  limit: number
  total: number
  totalPages: number
}

export interface ApiSuccess<T> {
  success: true
  data: T
  meta?: PageMeta
}

export type ApiErrorCode =
  | 'VALIDATION_ERROR'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'BAD_REQUEST'
  | 'TOO_MANY_REQUESTS'
  | 'INTERNAL_ERROR'
  | 'PASSWORD_CHANGE_REQUIRED'
  | 'NETWORK_ERROR'

export interface ApiErrorBody {
  success: false
  error: {
    statusCode: number
    code: ApiErrorCode | string
    message: string
    details?: unknown
    path: string
    timestamp: string
  }
}

export type SortOrder = 'ASC' | 'DESC'

export interface ListParams {
  page?: number
  limit?: number
  search?: string
  sortBy?: string
  sortOrder?: SortOrder
}

// ───────────── Enums ─────────────
export type Role = 'SUPER_ADMIN' | 'STAFF' | 'DOCTOR' | 'KIOSK'
/** The permission codes (spec §3.2); the labelled catalog comes from GET /permissions/catalog. */
export type PermissionCode =
  | 'PAYMENTS_VIEW'
  | 'PAYMENTS_VIEW_ALL'
  | 'PAYMENTS_CREATE'
  | 'PAYMENTS_EDIT'
  | 'PAYMENTS_DELETE'
  | 'REPORTS_DAILY'
  | 'REPORTS_MONTHLY'
  | 'REPORTS_YEARLY'
  | 'REPORTS_EXPORT'
  | 'DAY_CLOSE'
  | 'DAY_REOPEN'
  | 'PATIENTS_VIEW'
  | 'PATIENTS_CREATE'
  | 'PATIENTS_NAME_EDIT'
  | 'PATIENTS_DELETE'
  | 'PATIENTS_IMPORT'
  | 'MEDICAL_RECORDS_VIEW'
  | 'MEDICAL_RECORDS_VIEW_ALL'
  | 'MEDICAL_TEMPLATES_MANAGE'
  | 'APPOINTMENTS_VIEW'
  | 'APPOINTMENTS_MANAGE'
  | 'QUEUE_RESTORE'
  | 'PAYMENT_VALIDITY_SET'
  | 'PAYMENTS_BACKDATE'
  | 'SERVICES_VIEW'
  | 'SERVICES_MANAGE'
  | 'DOCTORS_VIEW'
  | 'DOCTORS_MANAGE'
  | 'STAFF_VIEW'
  | 'STAFF_MANAGE'
  | 'CONTRACTS_VIEW'
  | 'CONTRACTS_MANAGE'
  | 'GUARANTEE_LETTERS_VIEW'
  | 'GUARANTEE_LETTERS_UPLOAD'
  | 'LAB_RESULTS_VIEW'
  | 'LAB_RESULTS_MANAGE'
  | 'REAGENTS_VIEW'
  | 'REAGENTS_STOCK'
  | 'REAGENTS_MANAGE'
  | 'WEBSITE_MANAGE'
  | 'WEBSITE_SETTINGS'
  | 'SYSTEM_UPDATE'
  | 'FEEDBACK_VIEW'
  | 'SAMPLES_VIEW'
  | 'SAMPLES_MANAGE'
  | 'LAB_DISPOSALS_ENTER'
  | 'LAB_REFERRALS_MANAGE'
  | 'LAB_TESTS_MANAGE'
  | 'LAB_REPORTS_ENTER'
  | 'LAB_REPORTS_APPROVE'
  | 'LAB_CRITICAL_ACKNOWLEDGE'
  | 'LAB_FINDINGS_MANAGE'
  | 'LAB_JOURNALS_VIEW'
  | 'EQUIPMENT_VIEW'
  | 'EQUIPMENT_MANAGE'
  | 'TEMPERATURE_ENTER'
  | 'QC_ENTER'
  | 'QC_MANAGE'
  | 'ANALYZER_COUNTS_ENTER'
  | 'CONTROL_REPORTS_VIEW'
  | 'REAGENT_NORMS_MANAGE'
  | 'INVENTORY_COUNT'
  | 'REAGENT_WRITEOFF_APPROVE'
  | 'CONTROL_RUNS_ENTER'
  | 'HYGIENE_TRAINING_MANAGE'
  | 'HYGIENE_TRAINING_APPROVE'
export type UserStatus = 'ACTIVE' | 'INACTIVE' | 'BLOCKED'
export type Gender = 'MALE' | 'FEMALE'
export type PaymentMethod = 'CASH' | 'CARD' | 'TRANSFER' | 'CONTRACT'
export type PaymentStatus = 'PAID' | 'PARTIALLY_PAID' | 'UNPAID' | 'REFUNDED' | 'CANCELLED'
export type PaymentTransactionType = 'PAYMENT' | 'REFUND'
export type QueueStatus = 'WAITING' | 'CALLED' | 'IN_PROGRESS' | 'COMPLETED' | 'SKIPPED' | 'CANCELLED'
export type KioskRequestStatus = 'NEW' | 'IN_REVIEW' | 'PROCESSED' | 'CANCELLED'
export type VisitStatus = 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED'
export type AuditAction =
  | 'CREATE'
  | 'UPDATE'
  | 'DELETE'
  | 'LOGIN'
  | 'LOGOUT'
  | 'LOGIN_FAILED'
  | 'PASSWORD_CHANGE'
  | 'PAYMENT'
  | 'REFUND'
  | 'CANCEL'
  | 'QUEUE_CALL'
  | 'QUEUE_STATUS'
  | 'PRICE_CHANGE'
  | 'EXPORT'
  | 'DAY_CLOSE'
  | 'DAY_REOPEN'
  | 'GRANT'
  | 'REVOKE'
  | 'IMPORT'
  | 'UPLOAD'
  | 'SYSTEM_UPDATE'
  | 'BOT_ACCESS'
  | 'VIEW'
  | 'SIGN'
export type ReportPeriod = 'daily' | 'weekly' | 'monthly' | 'yearly'
export type ExportFormat = 'xlsx' | 'pdf'
export type ReportType = 'payments' | 'patients' | 'services' | 'doctors' | 'queues' | 'audit' | 'login-history'
export type PatientContractStatus = 'DRAFT' | 'ACTIVE' | 'COMPLETED' | 'CANCELLED'
export type ContractPaymentStatus = 'UNPAID' | 'PARTIAL' | 'PAID'

export const ROLES: Role[] = ['SUPER_ADMIN', 'STAFF', 'DOCTOR', 'KIOSK']
export const USER_STATUSES: UserStatus[] = ['ACTIVE', 'INACTIVE', 'BLOCKED']
export const GENDERS: Gender[] = ['MALE', 'FEMALE']
export const PAYMENT_METHODS: PaymentMethod[] = ['CASH', 'CARD', 'TRANSFER', 'CONTRACT']
export const PAYMENT_STATUSES: PaymentStatus[] = ['PAID', 'PARTIALLY_PAID', 'UNPAID', 'REFUNDED', 'CANCELLED']
export const QUEUE_STATUSES: QueueStatus[] = ['WAITING', 'CALLED', 'IN_PROGRESS', 'COMPLETED', 'SKIPPED', 'CANCELLED']
export const KIOSK_REQUEST_STATUSES: KioskRequestStatus[] = ['NEW', 'IN_REVIEW', 'PROCESSED', 'CANCELLED']
export const PATIENT_CONTRACT_STATUSES: PatientContractStatus[] = ['DRAFT', 'ACTIVE', 'COMPLETED', 'CANCELLED']
export const CONTRACT_PAYMENT_STATUSES: ContractPaymentStatus[] = ['UNPAID', 'PARTIAL', 'PAID']
export const AUDIT_ACTIONS: AuditAction[] = [
  'CREATE',
  'UPDATE',
  'DELETE',
  'LOGIN',
  'LOGOUT',
  'LOGIN_FAILED',
  'PASSWORD_CHANGE',
  'PAYMENT',
  'REFUND',
  'CANCEL',
  'QUEUE_CALL',
  'QUEUE_STATUS',
  'PRICE_CHANGE',
  'EXPORT',
  'DAY_CLOSE',
  'DAY_REOPEN',
  'GRANT',
  'REVOKE',
  'IMPORT',
  'UPLOAD',
  'SYSTEM_UPDATE',
  'BOT_ACCESS',
  'VIEW',
  'SIGN',
]
export const WEEKDAYS = ['1', '2', '3', '4', '5', '6', '7'] as const
export type Weekday = (typeof WEEKDAYS)[number]

// ───────────── Models ─────────────
export type UserRef = Pick<User, 'id' | 'firstName' | 'lastName'>
export type UserShort = Pick<User, 'id' | 'login' | 'firstName' | 'lastName' | 'role'>

// ───────────── Branches and addresses ─────────────
export interface BranchRef {
  id: string
  code: string
  name: string
}
export interface Branch extends BranchRef {
  regionId: number | null
  districtId: number | null
  address: string | null
  phone: string | null
  isMain: boolean
  isActive: boolean
  createdAt: string
  updatedAt: string
}
export interface ManagedBranch extends Branch {
  staffCount: number
}
export interface BranchStat {
  branchId: string
  code: string
  name: string
  isActive: boolean
  revenue: RevenueSummary
  newPatients: number
  visitsCompleted: number
}
export interface GeoName {
  id: number
  nameUz: string
  nameUzCyrl: string
  nameRu: string
}
export interface GeoUnit extends GeoName {
  regionId: number
  kind: 'DISTRICT' | 'CITY'
  isActive: boolean
}
export interface GeoRegion extends GeoName {
  kind: 'REPUBLIC' | 'REGION' | 'CAPITAL'
  units: GeoUnit[]
}

export interface User {
  roleDepartmentIds?: string[]
  departmentIds?: string[]
  id: string
  login: string
  role: Role
  /** null = head office. */
  branchId?: string | null
  /** Only in the session, profile and detail views. */
  branch?: BranchRef | null
  status: UserStatus
  firstName: string
  lastName: string
  middleName: string | null
  birthDate: string | null
  gender: Gender | null
  phone: string | null
  email: string | null
  address: string | null
  profession: string | null
  avatar: string | null
  mustChangePassword: boolean
  /** Only in the person's own data and for super admins. */
  twoFactorEnabled?: boolean
  mustSetupTwoFactor?: boolean
  lastLoginAt: string | null
  createdAt: string
  updatedAt: string
  doctor?: Doctor | null
  /** Effective permissions (super admin: all). Missing in sessions stored before the permission model. */
  permissions: PermissionCode[]
  /** Codes this user may grant to others. */
  grantable: PermissionCode[]
  roleId: string | null
  roleName: string | null
}

export interface PermissionCatalogItem {
  section: string
  code: PermissionCode
  labelUz: string
  labelRu: string
  labelEn?: string
  labelTr?: string
}

export interface RoleItem {
  departmentIds?: string[]
  id: string
  name: string
  description: string | null
  isSystem: boolean
  permissions: PermissionCode[]
  /** Codes every holder of the role may grant to others (a subset of `permissions`). */
  grantable: PermissionCode[]
  userCount: number
  createdAt: string
  updatedAt: string
}

export interface UserGrant {
  permission: PermissionCode
  canGrant: boolean
}

/** A role the current user may assign (`GET /permissions/roles`). */
export interface AssignableRole {
  id: string
  name: string
  description: string | null
  permissions: PermissionCode[]
  grantable: PermissionCode[]
}

export interface PermissionUserRow {
  id: string
  login: string
  firstName: string
  lastName: string
  role: Role
  roleId: string | null
  roleName: string | null
  rolePermissions: PermissionCode[]
  grants: UserGrant[]
}

export interface WorkDay {
  start: string
  end: string
}
export type WorkSchedule = Partial<Record<Weekday, WorkDay | null>>

export interface Doctor {
  id: string
  branchId?: string
  userId: string
  specialty: string
  roomNumber: string
  workSchedule: WorkSchedule
  isAvailable: boolean
  user?: Pick<User, 'id' | 'firstName' | 'lastName' | 'middleName' | 'phone' | 'status' | 'avatar'>
  services?: Service[]
  createdAt: string
  updatedAt: string
}

export interface Department {
  id: string
  name: string
  nameRu: string | null
  code: string
  queuePrefix: string
  description: string | null
  isActive: boolean
  sortOrder: number
  /** Its services end with a result file (laboratory, ultrasound…): laborant's pending list, receipt bot QR. */
  issuesResults: boolean
  servicesCount?: number
  createdAt: string
  updatedAt: string
}

export interface Service {
  id: string
  departmentId: string
  department?: Department
  name: string
  nameRu: string | null
  code: string
  price: number
  durationMinutes: number
  description: string | null
  isActive: boolean
  unit?: string
  /** MXIK (IKPU) and package codes for fiscal receipts. */
  fiscalCode?: string | null
  fiscalPackageCode?: string | null
  doctors?: Doctor[]
  createdAt: string
  updatedAt: string
}

export interface ServicePriceHistory {
  id: string
  serviceId: string
  oldPrice: number
  newPrice: number
  changedBy: UserRef | null
  changedAt: string
}

export interface Patient {
  id: string
  branchId?: string
  patientCode: string
  firstName: string
  lastName: string
  middleName: string | null
  birthDate: string | null
  gender: Gender | null
  phone: string | null
  email: string | null
  regionId?: number | null
  districtId?: number | null
  address: string | null
  passport: string | null
  profession: string | null
  avatar: string | null
  createdBy?: UserRef | null
  createdAt: string
  updatedAt: string
  /** Usable organization contracts the patient is listed on (patient search / detail). */
  orgContracts?: OrgContractRef[]
}

export interface CreatePatientDto {
  firstName: string
  lastName: string
  middleName?: string | null
  birthDate?: string | null
  gender?: Gender | null
  phone: string
  email?: string | null
  regionId?: number | null
  districtId?: number | null
  address?: string | null
  passport?: string | null
  profession?: string | null
  avatar?: string | null
}

export interface KioskRequestItem {
  id: string
  serviceId: string
  service?: Service
  serviceName: string
  price: number
}

export interface KioskRequest {
  id: string
  number: number
  status: KioskRequestStatus
  firstName: string
  lastName: string
  middleName: string | null
  phone: string
  birthDate: string | null
  gender: Gender | null
  items: KioskRequestItem[]
  totalAmount: number
  kioskUser?: Pick<User, 'id' | 'login'> | null
  processedBy?: UserRef | null
  /** Registrar currently reviewing the request (IN_REVIEW); returned by the backend beyond the base contract. */
  claimedBy?: UserRef | null
  claimedAt?: string | null
  processedAt: string | null
  paymentId: string | null
  matchedPatients?: Patient[]
  createdAt: string
}

export interface PaymentItem {
  id: string
  serviceId: string
  serviceName: string
  serviceCode: string
  departmentId: string
  doctorId: string | null
  price: number
  quantity: number
  unit?: string | null
  measure?: number | null
  amount: number
  /** Sold as part of this service package (snapshot of its name). */
  packageId?: string | null
  packageName?: string | null
  service?: Service
  doctor?: Doctor
}

export interface PaymentTransaction {
  id: string
  type: PaymentTransactionType
  method: PaymentMethod
  amount: number
  note: string | null
  createdBy?: UserRef
  createdAt: string
}

export interface Contract {
  id: string
  contractNumber: string
  organization: string | null
  note: string | null
  createdAt: string
}

export interface Payment {
  id: string
  branchId?: string
  receiptNumber: string
  patientId: string
  patient?: Patient
  items: PaymentItem[]
  totalAmount: number
  paidAmount: number
  remainingAmount: number
  refundedAmount: number
  method: PaymentMethod
  status: PaymentStatus
  contract?: Contract | null
  patientContractId: string | null
  patientContract?: { id: string; contractNumber: string } | null
  transactions?: PaymentTransaction[]
  queueTickets?: QueueTicket[]
  /** `GET /payments/:id`: its created day or a movement day is closed — edit / delete / cancel are refused (409 DAY_CLOSED). */
  dayClosed?: boolean
  /** `GET /reports/payments`: the method shown on the Reports page — cash confirmed by its day close is CARD. */
  reportMethod?: PaymentMethod
  note: string | null
  createdBy?: UserRef | null
  createdAt: string
  updatedAt: string
  /** Last correction (PATCH /payments/:id). */
  editedAt: string | null
  editedBy?: UserRef | null
  editReason: string | null
}

export type OnlineProvider = 'PAYME' | 'CLICK'

/** GET /payments/:id/online */
export interface OnlinePaymentView {
  /** Providers that are switched on. */
  providers: OnlineProvider[]
  /** Payme runs with its test key: no real money. */
  test: boolean
  amount: number
  /** null = the patient can pay online now. */
  blocked: 'CLOSED' | 'PAID' | 'CONTRACT' | 'PENDING' | null
  transactions: {
    id: string
    provider: OnlineProvider
    externalId: string
    amount: number
    /** 1 started, 2 paid, -1 cancelled, -2 refunded */
    state: 1 | 2 | -1 | -2
    isTest: boolean
    createdAt: string
    performedAt: string | null
    cancelledAt: string | null
    /** Fiscal receipts reported by the provider. */
    fiscal: { type: 'PERFORM' | 'CANCEL'; statusCode: number | null; message: string | null; receiptId: string | null; terminalId: string | null; fiscalSign: string | null; url: string | null }[]
  }[]
}

/** POST /payments/:id/online/links */
export interface OnlineLink {
  provider: OnlineProvider
  url: string
  qr: string
}

/** PATCH /payments/:id — omitted fields stay as they are. */
export interface EditPaymentDto {
  reason: string
  method?: PaymentMethod
  contractId?: string
  paidAmount?: number
  items?: { serviceId: string; doctorId: string; measure?: number; receivedAmount?: number }[]
}

export type QueuePatient = Pick<
  Patient,
  'id' | 'patientCode' | 'firstName' | 'lastName' | 'middleName' | 'phone' | 'birthDate' | 'gender'
>

export interface QueueTicket {
  id: string
  branchId?: string
  ticketNumber: string
  prefix: string
  sequence: number
  queueDate: string
  status: QueueStatus
  patientId: string
  patient?: QueuePatient
  doctorId: string | null
  doctor?: Doctor
  departmentId: string
  department?: Department
  paymentId: string | null
  roomNumber: string | null
  services: { id: string; name: string }[]
  calledAt: string | null
  calledCount: number
  startedAt: string | null
  completedAt: string | null
  /** Booked time when the patient came by appointment. */
  appointmentAt: string | null
  createdAt: string
}

export interface Visit {
  id: string
  queueTicketId: string
  patientId: string
  doctorId: string
  status: VisitStatus
  startedAt: string
  endedAt: string | null
}

export interface AuditLog {
  id: string
  user?: UserShort | null
  action: AuditAction
  module: string
  entity: string
  entityId: string | null
  oldValue: Record<string, unknown> | null
  newValue: Record<string, unknown> | null
  description: string | null
  ip: string | null
  userAgent: string | null
  createdAt: string
}

export interface LoginHistory {
  id: string
  user?: UserShort | null
  loginAttempt: string
  success: boolean
  failureReason: string | null
  ip: string | null
  userAgent: string | null
  browser: string | null
  os: string | null
  device: string | null
  loginAt: string
  logoutAt: string | null
}

export interface ContactPanel {
  enabled: boolean
  telegram: string
  instagram: string
  phone: string
  text: string
}

export interface SystemSettings {
  idleTimeoutMinutes?: number
  receiptValidityDays?: number
  hospitalName: string
  phone: string
  address: string
  logo: string | null
  receiptHeader: string
  receiptFooter: string
  currency: string
  timezone: string
  workingHours: { start: string; end: string }
  voiceAnnouncements: boolean
  announcementLanguage: 'uz' | 'ru' | 'en' | 'tr'
  stamp: string | null
  contractTerms: string
  contactPanel: ContactPanel
  /** Telegram bot: search by name + birth year or a typed phone (without the verified contact). */
  telegramSearchEnabled: boolean
  labUploadsNeedApproval: boolean
  equipmentAlertDays: number
  feedbackEnabled: boolean
  resultsRequirePayment: boolean
  suspiciousActionAlerts: boolean
  criticalResultTelegram: boolean
  disposalNeedsConfirmation: boolean
  analyzerGapTolerance: number
  inventoryGapAlertPercent: number
  reagentTwoPersonControl: boolean
  smsResultReady: boolean
  smsResultText: string
  smsAppointmentReminder: boolean
  smsReminderText: string
  labAccreditation: string
  requisites: ClinicRequisites
}

/** GET /sms/status: messages of the last 7 days. */
export interface SmsOverview {
  state: 'OFF' | 'TEST' | 'ON'
  sent: number
  delivered: number
  failed: number
  queued: number
  lastError: { at: string; error: string } | null
}

export interface ClinicRequisites {
  legalName: string
  taxId: string
  bankName: string
  bankAccount: string
  bankMfo: string
  oked: string
  directorName: string
  accountantName: string
  vatPercent: number
}

export type PublicSettings = Pick<
  SystemSettings,
  'hospitalName' | 'logo' | 'phone' | 'address' | 'currency' | 'timezone' | 'voiceAnnouncements' | 'announcementLanguage'
>

// ───────────── Patient contracts ─────────────
export type ContractPatient = Pick<
  Patient,
  'id' | 'patientCode' | 'firstName' | 'lastName' | 'middleName' | 'phone' | 'birthDate' | 'passport' | 'address'
>

export interface PatientContractItem {
  id: string
  serviceId: string
  serviceName: string
  serviceCode: string
  doctor: { id: string; name: string; roomNumber: string } | null
  quantity: number
  usedQuantity: number
  remainingQuantity: number
  catalogPrice: number
  price: number
  amount: number
}

export interface ContractSummary {
  billable: number
  netPaid: number
  remaining: number
  consumed: number
  /** null — credit is allowed */
  availableToUse: number | null
  refundable: number
}

export interface PatientContract {
  id: string
  contractNumber: string
  status: PatientContractStatus
  patient: ContractPatient
  diagnosis: string
  allowCredit: boolean
  validUntil: string | null
  paymentTerms: string | null
  payerContract: OrgContractRef | null
  items: PatientContractItem[]
  totalAmount: number
  paidAmount: number
  paymentStatus: ContractPaymentStatus
  summary: ContractSummary
  payment: Payment | null
  /** Only the lines of the viewer's payment departments are included; the contract is read-only for them. */
  scopedPartial?: boolean
  tickets: QueueTicket[]
  verificationToken: string
  activatedAt: string | null
  completedAt: string | null
  cancelledAt: string | null
  cancelReason: string | null
  createdBy: UserRef | null
  createdAt: string
  updatedAt: string
}

export interface PatientContractListItem {
  id: string
  branchId?: string
  contractNumber: string
  status: PatientContractStatus
  patient: ContractPatient
  totalAmount: number
  paidAmount: number
  paymentStatus: ContractPaymentStatus
  usedUnits: number
  totalUnits: number
  validUntil: string | null
  createdAt: string
}

export interface ContractUseResult {
  contract: PatientContract
  tickets: QueueTicket[]
}

export interface ContractVerification {
  contractNumber: string
  issuedAt: string
  validUntil: string | null
  status: PatientContractStatus
  patientInitials: string
  clinic: { name: string; logo: string | null; stamp: string | null }
}

// ───────────── Auth ─────────────
export interface AuthResponse {
  accessToken: string
  expiresIn: number
  user: User
}

/** /auth/login when a code is asked next (POST /auth/login/verify): from the authenticator app, or sent to Telegram. */
export interface TwoFactorChallenge {
  twoFactorRequired: true
  challengeId: string
  expiresIn: number
  method: 'APP' | 'TELEGRAM'
  /** The super admin may ask for a Telegram code instead (POST /auth/login/telegram). */
  telegramAvailable: boolean
}

export interface TwoFactorStatus {
  available: boolean
  enabled: boolean
  enabledAt: string | null
  required: boolean
  setupRequired: boolean
  recoveryCodesLeft: number
}

export interface TwoFactorSetupData {
  key: string
  uri: string
  qr: string
  expiresInMinutes: number
}

export interface TwoFactorEnabled {
  session: AuthResponse
  recoveryCodes: string[]
}

export interface TwoFactorPolicy {
  accountTypes: ('SUPER_ADMIN' | 'STAFF' | 'DOCTOR')[]
  roleIds: string[]
  coverage: { accountType: 'SUPER_ADMIN' | 'STAFF' | 'DOCTOR'; roleId: string | null; total: number; enabled: number }[]
  serverTime: string
}

export type LoginResponse = AuthResponse | TwoFactorChallenge

// ───────────── Kiosk ─────────────
export interface KioskCatalogDepartment extends Department {
  services: Service[]
}
export interface KioskCatalog {
  departments: KioskCatalogDepartment[]
}
export interface CreateKioskRequestDto {
  firstName: string
  lastName: string
  middleName?: string
  phone: string
  birthDate?: string
  gender?: Gender
  serviceIds: string[]
}

// ───────────── Checkout ─────────────
export interface CheckoutDto {
  idempotencyKey: string
  kioskRequestId?: string
  /** Today's appointment the patient came for. */
  appointmentId?: string
  patientId?: string
  patient?: CreatePatientDto
  items: { serviceId: string; doctorId: string; measure?: number; receivedAmount?: number }[]
  method: PaymentMethod
  paidAmount: number
  /** Organization contract (required for CONTRACT). */
  contractId?: string
  note?: string
  /** Earlier day (YYYY-MM-DD) to book the payment on; needs PAYMENTS_BACKDATE. Omit for today. */
  paymentDate?: string
}

export interface ReceiptTicket {
  ticketNumber: string
  roomNumber: string | null
  doctorName: string
  departmentName: string
  services: string[]
}

export interface Receipt {
  hospitalName: string
  hospitalPhone: string
  hospitalAddress: string
  header: string
  footer: string
  receiptNumber: string
  date: string
  patientName: string
  patientCode: string
  items: { name: string; price: number; quantity: number; amount: number; unit?: string | null; measure?: number | null; packageName?: string | null }[]
  totalAmount: number
  paidAmount: number
  remainingAmount: number
  method: PaymentMethod
  contractNumber: string | null
  validUntil?: string | null
  status: PaymentStatus
  cashier: string
  tickets: ReceiptTicket[]
  /** Lab results bot link + its QR (PNG data URL); null while the bot is off or nothing on it issues a result. */
  telegramBotUrl: string | null
  telegramQr: string | null
  /** Fiscal receipts of the money paid online; the QR holds the tax authority's address. */
  fiscal?: { url: string; qr: string }[]
}

export interface CheckoutResult {
  patient: Patient
  payment: Payment
  tickets: QueueTicket[]
  receipt: Receipt
}

// ───────────── Queue board ─────────────
export interface QueueBoardCurrent {
  ticketNumber: string
  roomNumber: string | null
  departmentName: string
  doctorName: string
  calledAt: string
  status: 'CALLED' | 'IN_PROGRESS'
}
export interface QueueBoard {
  branch: BranchRef
  current: QueueBoardCurrent[]
  waiting: { ticketNumber: string; departmentName: string; roomNumber: string | null }[]
  settings: { hospitalName: string; voiceAnnouncements: boolean; announcementLanguage: 'uz' | 'ru' | 'en' | 'tr' }
  serverTime: string
}

// ───────────── Reports ─────────────
export interface RevenueSummary {
  cash: number
  card: number
  transfer: number
  contract: number
  total: number
  refunded: number
  count: number
  debt: number
}
export interface RevenuePoint {
  period: string
  cash: number
  card: number
  transfer: number
  contract: number
  total: number
  count: number
}
export interface ServiceStat {
  serviceId: string
  name: string
  code: string
  departmentName: string
  count: number
  amount: number
}
export interface DoctorStat {
  doctorId: string
  name: string
  specialty: string
  roomNumber: string
  servicesCount: number
  patientsServed: number
  amount: number
}
export interface DepartmentStat {
  departmentId: string
  name: string
  servicesCount: number
  amount: number
  patients: number
}
export interface DashboardStats {
  today: {
    patients: number
    newPatients: number
    services: number
    payments: number
    revenue: RevenueSummary
    waiting: number
    inProgress: number
    completed: number
    activeDoctors: number
    pendingKioskRequests: number
  }
  revenueLast30Days: RevenuePoint[]
  paymentMethods: { method: PaymentMethod; amount: number; count: number }[]
  topServices: ServiceStat[]
  doctors: DoctorStat[]
  departments: DepartmentStat[]
}
export type QueueReportSummary = Record<QueueStatus, number> & {
  avgWaitMinutes: number | null
  avgServiceMinutes: number | null
}

// ───────────── Day close ─────────────
export interface DayClosureItem {
  id: string
  closureId: string
  paymentId: string
  paymentItemId: string | null
  label: string
  method: PaymentMethod
  amount: number
}

export interface DayClosure {
  id: string
  date: string
  total: number
  paymentsCount: number
  byMethod: Record<PaymentMethod, number>
  note: string | null
  closedById: string
  closedBy?: UserRef | null
  closedAt: string
  items?: DayClosureItem[]
}

export interface DayClosePaymentItem {
  paymentItemId: string
  serviceName: string
  departmentId: string
  departmentName: string
  doctorName: string
  amount: number
}

export interface DayClosePayment {
  paymentId: string
  receiptNumber: string
  createdAt: string
  createdOnDay: boolean
  patient: { id: string; patientCode: string; fullName: string }
  /** Checkout method — information only; money is per movement method in `dayByMethod`. */
  paymentMethod: PaymentMethod
  status: PaymentStatus
  totalAmount: number
  dayByMethod: Partial<Record<PaymentMethod, number>>
  contract: { id: string; contractNumber: string; organization: string | null } | null
  closedAfter: boolean
  items: DayClosePaymentItem[]
}

export interface DayCloseView {
  date: string
  closure: DayClosure | null
  payments: DayClosePayment[]
  recent: DayClosure[]
}

export interface DayCloseLine {
  paymentId: string
  method: PaymentMethod
  paymentItemId?: string | null
  amount: number
}

export interface PatientHistory {
  payments: Payment[]
  tickets: QueueTicket[]
  visits: Visit[]
}

// ───────────── Realtime events ─────────────
/** Every realtime event names its branch. */
interface BranchEvent {
  branchId: string
}
export interface QueueUpdatedEvent extends BranchEvent {
  ticketId: string
  ticketNumber: string
  status: QueueStatus
  doctorId: string | null
  departmentId: string
}
export interface QueueCalledEvent extends BranchEvent {
  ticketId: string
  ticketNumber: string
  roomNumber: string | null
  doctorName: string
  departmentName: string
  calledAt: string
  calledCount: number
}
export interface KioskNewEvent extends BranchEvent {
  id: string
  number: number
  fullName: string
  totalAmount: number
  servicesCount: number
}
export interface KioskUpdatedEvent extends BranchEvent {
  id: string
  status: KioskRequestStatus
}
export interface PaymentUpdatedEvent extends BranchEvent {
  id: string
  status: PaymentStatus
}
export interface ServerToClientEvents {
  'queue:updated': (e: QueueUpdatedEvent) => void
  'queue:called': (e: QueueCalledEvent) => void
  'kiosk:new': (e: KioskNewEvent) => void
  'kiosk:updated': (e: KioskUpdatedEvent) => void
  'payment:updated': (e: PaymentUpdatedEvent) => void
  'lab:critical': (e: { id: string; raised: boolean }) => void
}

// ───────────── System update ─────────────
export interface UpdateState {
  supported: boolean
  available: boolean
  current: string | null
  remote: string | null
  count: number
  checkedAt: string | null
  updateTime: string
  commits: { hash: string; subject: string }[]
  requested: string | null
  lastUpdate: string | null
  lastFailed: boolean
}

// ───────────── Organization contracts (spec §6) ─────────────
export interface OrgContractRef {
  id: string
  contractNumber: string
  organization: string | null
}

/** Spending against a contract's amount (null when the contract has no amount limit). */
export interface ContractBalance {
  amountLimit: number
  used: number
  remaining: number
  usedPercent: number
  /** 0 ok, 1 past the alert percent, 2 exhausted. */
  level: 0 | 1 | 2
}

export interface OrgContract extends OrgContractRef {
  branchId?: string
  startDate: string | null
  endDate: string | null
  isActive: boolean
  /** Active and within its period today. */
  usable: boolean
  note: string | null
  hasFile: boolean
  fileName: string | null
  fileMime: string | null
  fileSize: number | null
  clientsFileName: string | null
  clientsCount: number
  paymentsCount: number
  balance: ContractBalance | null
  alertPercent: number
  createdBy: UserRef | null
  createdAt: string
  updatedAt: string
}

export interface OrgContractOption extends OrgContractRef {
  clientsCount: number
  balance: ContractBalance | null
  /** Only when asked with `patientId`. */
  isMember?: boolean
}

export interface ContractClient {
  id: string
  patientId: string
  patientCode: string
  firstName: string
  lastName: string
  middleName: string | null
  phone: string | null
  birthDate: string | null
  position: string | null
  note: string | null
  createdAt: string
}

export interface ImportRowError {
  row: number
  message: string
}

export interface ImportResult {
  total: number
  created: number
  linked: number
  alreadyInList: number
  skipped: number
  columns: Record<string, string>
  errors: ImportRowError[]
}

export interface OrgContractUploadResult {
  contract: OrgContract
  import: ImportResult | null
}

// ───────────── Guarantee letters (spec §7) ─────────────
export const GUARANTEE_LETTER_KINDS = ['TEMPLATE', 'LETTER'] as const
export type GuaranteeLetterKind = (typeof GUARANTEE_LETTER_KINDS)[number]

export interface GuaranteeLetter {
  id: string
  title: string
  kind: GuaranteeLetterKind
  note: string | null
  fileName: string
  fileMime: string
  fileSize: number
  contract: OrgContractRef | null
  createdBy: UserRef | null
  createdAt: string
}

// ───────────── Lab results + Telegram bot ─────────────
export interface LabResult {
  id: string
  patientId: string
  queueTicketId: string | null
  ticketNumber: string | null
  title: string
  note: string | null
  fileName: string
  fileMime: string
  fileSize: number
  createdBy: UserRef | null
  createdAt: string
  /** Telegram chats the file reached / failed to reach. */
  delivery: { sent: number; failed: number }
  /** SMS notice "your result is ready"; null = none was sent. */
  sms?: 'SENT' | 'DELIVERED' | 'FAILED' | null
  verifyCode?: string
  /** Null: waiting for the lab head's approval. */
  releasedAt?: string | null
  labReportId?: string | null
  /** The visit is not paid yet: no print, download or bot delivery until it is. */
  awaitingPayment?: boolean
}

export interface PatientLabResults {
  items: LabResult[]
  /** The patient's current phone is verified in the bot (new results are sent there). */
  telegramLinked: boolean
}

export interface PendingResultTicket {
  ticketId: string
  ticketNumber: string
  queueDate: string
  status: QueueStatus
  patient: Pick<Patient, 'id' | 'patientCode' | 'firstName' | 'lastName' | 'middleName'>
  services: string[]
  startedAt: string | null
  completedAt: string | null
}

export interface PendingResults {
  /** The doctor provides a service of a result-issuing department. */
  enabled: boolean
  items: PendingResultTicket[]
}

export interface StaffBotView extends TelegramBotStatus {
  link: { username: string | null; linkedAt: string; notify: boolean } | null
}
export interface TelegramBotStatus {
  enabled: boolean
  running: boolean
  username: string | null
}

// ───────────── Patient import (spec §8.1) ─────────────
export interface PatientDraft {
  lastName: string
  firstName: string
  middleName: string | null
  phone: string | null
  birthDate: string | null
  birthYear: number | null
  gender: Gender | null
  address: string | null
  passport: string | null
}

export interface PatientImportResult {
  total: number
  toCreate: number
  duplicatesInDb: number
  duplicatesInFile: number
  skipped: number
  columns: Record<string, string>
  preview: PatientDraft[]
  errors: ImportRowError[]
  created?: number
}

// ───────────── Public website (news / articles) ─────────────

export const WEBSITE_LOCALES = ['uz', 'ru', 'en', 'tr'] as const
export type WebsiteLocale = (typeof WEBSITE_LOCALES)[number]

export interface Article {
  id: string
  slug: string
  locale: WebsiteLocale
  title: string
  excerpt: string | null
  content: string
  /** Only in `GET /website-admin/articles/:id` (data URL). */
  coverImage?: string | null
  hasCover: boolean
  hasVideo: boolean
  videoSize: number | null
  /** Seconds. */
  videoDuration: number | null
  /** processing (made into qualities on the server) → ready, or failed; null = no video */
  videoStatus: 'processing' | 'ready' | 'failed' | null
  videoProgress: number | null
  /** 2160, 1440, 1080, 720, 480, 360 — best first */
  videoQualities: number[]
  videoWidth: number | null
  videoHeight: number | null
  isPublished: boolean
  publishedAt: string | null
  /** End of its time on the site: then it disappears and is deleted with cover and video. Null = no limit. */
  expiresAt: string | null
  createdBy?: UserRef | null
  createdAt: string
  updatedAt: string
}

export interface SiteTexts {
  heroTitle: string
  heroText: string
  about: string
}

export type SiteContent = Record<WebsiteLocale, SiteTexts>

/** Sozlamalar → Veb-sayt. `lastRequestAt`: when the website last asked the API for data (null = not since the API started). */
export interface WebsiteSettings {
  enabled: boolean
  siteUrl: string
  /** Empty: the site shows the clinic's name. */
  siteName: string
  /** The site's own links, separate from the staff Kontakt panel. */
  telegram: string
  instagram: string
  facebook: string
  lastRequestAt?: string | null
}

// ───────────── Reagent stock ─────────────
export type ReagentMovementType = 'IN' | 'OUT' | 'ADJUST'
/** 0 ok, 1 at or below the minimum, 2 out of stock. */
export type StockLevel = 0 | 1 | 2

export interface Reagent {
  id: string
  name: string
  unit: string
  department: { id: string; name: string; code: string } | null
  quantity: number
  minQuantity: number
  level: StockLevel
  note: string | null
  isActive: boolean
  /** Earliest expiry of a batch still in stock (YYYY-MM-DD) */
  nextExpiry: string | null
  createdBy: UserRef | null
  createdAt: string
  updatedAt: string
}

/** A received batch with its expiry date; level 0 fine, 1 expires within 30 days, 2 expired. */
export interface ReagentLot {
  id: string
  lotNumber: string | null
  expiresOn: string
  receivedQty: number
  remainingQty: number
  level: 0 | 1 | 2
  daysLeft: number
  createdBy: UserRef | null
  createdAt: string
}

export interface ExpiringLot extends ReagentLot {
  reagent: { id: string; name: string; unit: string; department: string | null }
}

export interface ReagentMovement {
  id: string
  type: ReagentMovementType
  /** Signed: positive adds to the stock. */
  change: number
  balanceAfter: number
  unitPrice?: number | null
  note: string | null
  createdBy: UserRef | null
  createdAt: string
}

export interface ReagentSummary {
  total: number
  low: number
  out: number
}

// ─── Month comparison (/reports/month-compare) ───
export interface CompareMetrics {
  amount: number
  servicesCount: number
  patients: number
}

export interface CompareRow {
  id: string
  name: string
  specialty?: string
  current: CompareMetrics
  previous: CompareMetrics
  /** Percent, one decimal; null when the previous month had nothing. */
  amountChange: number | null
  servicesChange: number | null
  patientsChange: number | null
}

export interface MonthComparison {
  month: string
  previousMonth: string
  current: { dateFrom: string; dateTo: string }
  previous: { dateFrom: string; dateTo: string }
  partial: boolean
  totals: Omit<CompareRow, 'id' | 'name' | 'specialty'>
  departments: CompareRow[]
  doctors: CompareRow[]
}
