type UserRef = { id: string; firstName: string; lastName: string } | null

export type FindingState = 'OPEN' | 'NOTIFIED' | 'NOT_REQUIRED' | 'WITHDRAWN'
export interface FindingNotification {
  id: string
  recipient: string
  channel: string | null
  reference: string | null
  note: string | null
  notifiedAt: string
  createdAt: string
  createdBy: UserRef
}
export interface Finding {
  id: string
  branchId: string
  state: FindingState
  title: string
  items: { kind: 'TEST' | 'ORGANISM' | 'SITE_TEST'; name: string; value: string | null }[]
  isPreliminary: boolean
  foundAt: string
  changedAt: string
  patient: { id: string; patientCode: string; firstName: string; lastName: string; middleName: string | null; birthDate: string | null; phone: string | null; address: string | null } | null
  site: { organization: string; objectName: string; address: string | null; name: string; barcode: string } | null
  notifications: FindingNotification[]
  notRequiredReason: string | null
  notRequiredBy: UserRef
  withdrawnAt: string | null
  withdrawReason: string | null
}

export const JOURNAL_COLUMN_KEYS = [
  'NUMBER', 'RECEIVED_AT', 'BARCODE', 'SUBJECT', 'CODE', 'BIRTH_DATE', 'GENDER', 'ADDRESS', 'PHONE', 'ORGANIZATION',
  'SAMPLE_TYPE', 'SERVICES', 'STARTED_AT', 'RESULT', 'SENSITIVITY', 'POSITIVE', 'RESULT_AT', 'PERFORMED_BY', 'APPROVED_BY', 'EMPTY',
] as const
export type JournalColumnKey = (typeof JOURNAL_COLUMN_KEYS)[number]
export type JournalSource = 'ALL' | 'PATIENT' | 'SITE'
export interface LabJournal {
  id: string
  name: string
  source: JournalSource
  serviceIds: string[]
  columns: { key: JournalColumnKey; title: string }[]
  isActive: boolean
}

export type StatisticsSection = 'TESTS' | 'ORGANISMS' | 'SITE_SAMPLES' | 'SITE_TESTS'
export interface StatisticsCell { count: number; positive: number | null }
export interface LabStatistics {
  year: number
  rows: { section: StatisticsSection; name: string; months: StatisticsCell[]; total: StatisticsCell }[]
}
