/** Account type (spec D1). What a STAFF/DOCTOR account may do is decided by permissions, not by this value. */
export enum Role {
  SUPER_ADMIN = 'SUPER_ADMIN',
  STAFF = 'STAFF',
  DOCTOR = 'DOCTOR',
  KIOSK = 'KIOSK',
}

export enum UserStatus {
  ACTIVE = 'ACTIVE',
  INACTIVE = 'INACTIVE',
  BLOCKED = 'BLOCKED',
}

export enum Gender {
  MALE = 'MALE',
  FEMALE = 'FEMALE',
}

export enum PaymentMethod {
  CASH = 'CASH',
  CARD = 'CARD',
  /** Bank transfer (spec §5.1) — same rules as CARD. */
  TRANSFER = 'TRANSFER',
  CONTRACT = 'CONTRACT',
}

export enum PaymentStatus {
  PAID = 'PAID',
  PARTIALLY_PAID = 'PARTIALLY_PAID',
  UNPAID = 'UNPAID',
  REFUNDED = 'REFUNDED',
  CANCELLED = 'CANCELLED',
}

export enum PaymentTransactionType {
  PAYMENT = 'PAYMENT',
  REFUND = 'REFUND',
}

export enum QueueStatus {
  WAITING = 'WAITING',
  CALLED = 'CALLED',
  IN_PROGRESS = 'IN_PROGRESS',
  COMPLETED = 'COMPLETED',
  SKIPPED = 'SKIPPED',
  CANCELLED = 'CANCELLED',
}

export enum KioskRequestStatus {
  NEW = 'NEW',
  IN_REVIEW = 'IN_REVIEW',
  PROCESSED = 'PROCESSED',
  CANCELLED = 'CANCELLED',
}

export enum VisitStatus {
  IN_PROGRESS = 'IN_PROGRESS',
  COMPLETED = 'COMPLETED',
  CANCELLED = 'CANCELLED',
}

export enum AuditAction {
  CREATE = 'CREATE',
  UPDATE = 'UPDATE',
  DELETE = 'DELETE',
  LOGIN = 'LOGIN',
  LOGOUT = 'LOGOUT',
  LOGIN_FAILED = 'LOGIN_FAILED',
  PASSWORD_CHANGE = 'PASSWORD_CHANGE',
  PAYMENT = 'PAYMENT',
  REFUND = 'REFUND',
  CANCEL = 'CANCEL',
  QUEUE_CALL = 'QUEUE_CALL',
  QUEUE_STATUS = 'QUEUE_STATUS',
  PRICE_CHANGE = 'PRICE_CHANGE',
  EXPORT = 'EXPORT',
  GRANT = 'GRANT',
  REVOKE = 'REVOKE',
  DAY_CLOSE = 'DAY_CLOSE',
  DAY_REOPEN = 'DAY_REOPEN',
  IMPORT = 'IMPORT',
  UPLOAD = 'UPLOAD',
  SYSTEM_UPDATE = 'SYSTEM_UPDATE',
  /** A patient's lab results were found or sent by the Telegram bot without a verified phone (name / typed number search). */
  BOT_ACCESS = 'BOT_ACCESS',
  /** A patient's medical record was opened. */
  VIEW = 'VIEW',
  /** A visit note was signed. */
  SIGN = 'SIGN',
}

export enum ReportPeriod {
  DAILY = 'daily',
  WEEKLY = 'weekly',
  MONTHLY = 'monthly',
  YEARLY = 'yearly',
}

export enum ExportFormat {
  XLSX = 'xlsx',
  PDF = 'pdf',
}

export enum ReportType {
  PAYMENTS = 'payments',
  PATIENTS = 'patients',
  SERVICES = 'services',
  DOCTORS = 'doctors',
  QUEUES = 'queues',
  AUDIT = 'audit',
  LOGIN_HISTORY = 'login-history',
}

export enum SortOrder {
  ASC = 'ASC',
  DESC = 'DESC',
}

export enum PatientContractStatus {
  DRAFT = 'DRAFT',
  ACTIVE = 'ACTIVE',
  COMPLETED = 'COMPLETED',
  CANCELLED = 'CANCELLED',
}

export enum ContractPaymentStatus {
  UNPAID = 'UNPAID',
  PARTIAL = 'PARTIAL',
  PAID = 'PAID',
}
