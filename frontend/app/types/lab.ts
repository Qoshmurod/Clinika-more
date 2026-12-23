import type { CriticalAlert } from './critical'
import type { ExternalSource } from './referral'
/** API types of the laboratory features (samples, structured results, equipment, control). */

export interface UserRef {
  id: string
  firstName: string
  lastName: string
}

// ───────────── lab control ─────────────
export interface AnalyzerView {
  id: string
  name: string
  model: string | null
  serialNumber: string | null
  status: string
  services: { serviceId: string; name: string; code: string; runs: number }[]
  lastCount: { day: string; readingEnd: number } | null
}

export interface AnalyzerCountView {
  id: string
  day: string
  readingStart: number
  readingEnd: number
  qcRuns: number
  repeatRuns: number
  note: string | null
  enteredBy: UserRef | null
  createdAt: string
  correctedAt: string | null
  correctedBy: UserRef | null
  correctionReason: string | null
}

export interface ReconciliationRow {
  equipmentId: string
  equipmentName: string
  day: string
  missingEntry: boolean
  count: AnalyzerCountView | null
  runs?: number
  patientRuns?: number
  registered: number
  unpaid: number
  gap?: number
  missingBefore?: number
  flagged?: boolean
}

export interface ReconciliationReport {
  dateFrom: string
  dateTo: string
  tolerance: number
  rows: ReconciliationRow[]
  totals: { runs: number; patientRuns: number; registered: number; unpaid: number; unregistered: number; missingBefore: number; flaggedDays: number; missingEntries: number }
}

export interface ReagentNormView {
  id: string
  service: { id: string; name: string; code: string }
  reagent: { id: string; name: string; unit: string }
  amount: number
  /** Culture media: liters of prepared medium per test and grams of dry powder per liter. */
  mediumLiters: number | null
  powderGramsPerLiter: number | null
  /** analysis stage (1 = first) */
  stage: number
  createdAt: string
}

export interface ReagentUsageRow {
  reagent: { id: string; name: string; unit: string; isActive: boolean }
  opening: number
  received: number
  normUsed: number
  manualUsed: number
  writtenOff: number
  inventoryDiff: number
  otherAdjust: number
  closing: number
  expected: number
  shortfall: number
  tests: number
  controls: number
  lastCountAt: string | null
}

export interface ControlRunView {
  id: string
  day: string
  service: { id: string; name: string; code: string }
  runs: number
  note: string | null
  createdBy: UserRef | null
  createdAt: string
  cancelledAt: string | null
  cancelledBy: UserRef | null
  cancelReason: string | null
  lateExtra?: number | null
}

export interface BalanceRow {
  reagent: { id: string; name: string; unit: string; isActive: boolean; department: string | null }
  opening: number
  received: number[]
  used: number[]
  receivedTotal: number
  usedTotal: number
  normUsed: number
  manualUsed: number
  writtenOff: number
  inventoryDiff: number
  otherAdjust: number
  closing: number
  tests: number
  controls: number
  /** weighted average price of the priced receipts (so‘m per unit); null = no price entered */
  price: number | null
  sums: { opening: number | null; received: number | null; used: number | null; closing: number | null }
}

export interface BalanceReport {
  year: number
  departmentId: string | null
  department: string | null
  rows: BalanceRow[]
}

export interface MonthlyBalanceReport extends BalanceReport {
  month: number
  dateFrom: string
  dateTo: string
  /** days in the month: received / used of each row have one value per day */
  days: number
  services: StaffServiceUsage[]
}

export type InventoryStatus = 'DRAFT' | 'CONFIRMED' | 'CANCELLED'
export interface InventoryView {
  id: string
  status: InventoryStatus
  note: string | null
  countedBy: UserRef | null
  createdAt: string
  confirmedBy: UserRef | null
  confirmedAt: string | null
  cancelledAt: string | null
  lines: { reagentId: string; name: string; unit: string; counted: number; systemQty: number | null; currentQty: number; diff: number | null; shortagePercent: number | null }[]
  totals: { lines: number; shortageLines: number; surplusLines: number }
}

export type WriteoffReason = 'EXPIRED' | 'DAMAGED' | 'SPILLED' | 'CALIBRATION' | 'OTHER'
export type WriteoffStatus = 'PENDING' | 'APPROVED' | 'REJECTED'
export interface WriteoffView {
  id: string
  reagent: { id: string; name: string; unit: string }
  quantity: number
  reason: WriteoffReason
  note: string | null
  status: WriteoffStatus
  requestedBy: UserRef | null
  requestedAt: string
  decidedBy: UserRef | null
  decidedAt: string | null
  decisionNote: string | null
  lot: { id: string; lotNumber: string | null; expiresOn: string } | null
}

// ---------- norm import ----------

export type NormImportWarning = 'MEDIUM_UNIT' | 'UNIT_DIFFERS' | 'LITERS_SUSPICIOUS' | 'ROUNDED'
export interface NormImportLine {
  name: string
  unit: string | null
  sourceRow: number
  amount: number | null
  mediumLiters: number | null
  powderGramsPerLiter: number | null
  reagent: { id: string; name: string; unit: string; score: number } | null
  perTest: number | null
  warnings: NormImportWarning[]
}
export interface NormImportBlock {
  key: string
  sheet: string
  alsoIn: string[]
  sourceRow: number
  title: string
  kind: 'standard' | 'medium'
  service: { id: string; name: string; score: number; currentNorms: number } | null
  lines: NormImportLine[]
}
export interface NormImportPreview {
  fileName: string
  sha256: string
  blocks: NormImportBlock[]
}

// ---------- staff usage ----------

export interface StaffServiceUsage {
  service: { id: string; name: string; code: string }
  tests: number
  controls: number
  /** per month of the report's `months` */
  byMonth: { tests: number[]; controls: number[] }
  reagents: { reagent: { id: string; name: string; unit: string }; perTest: number; mediumLiters: number | null; powderGramsPerLiter: number | null; stage: number; tests: number; used: number }[]
}

export interface StaffUsageRow {
  user: { id: string; firstName: string; lastName: string } | null
  tests: number
  controls: number
  services: StaffServiceUsage[]
  totals: { reagent: { id: string; name: string; unit: string }; used: number }[]
}
export interface StaffUsageReport {
  dateFrom: string
  dateTo: string
  departmentId: string | null
  department: string | null
  /** 'YYYY-MM' of each month in the period */
  months: string[]
  staff: StaffUsageRow[]
}

// ───────────── samples ─────────────
export type SampleStatus = 'RECEIVED' | 'IN_ANALYSIS' | 'READY' | 'REJECTED'
export interface LabPatientRef {
  id: string
  patientCode: string
  firstName: string
  lastName: string
  middleName: string | null
  birthDate?: string | null
  gender?: 'MALE' | 'FEMALE' | null
}
export interface LabSampleView {
  id: string
  barcode: string
  status: SampleStatus
  sampleType: string
  note: string | null
  /** null: taken at an organization's site, then `act` and `object` are set */
  patient: LabPatientRef | null
  act: { id: string; actNumber: string; organization: string; objectName: string } | null
  object: { kind: SampleObjectKind; name: string; samplingPoint: string | null } | null
  queueTicket: { id: string; ticketNumber: string; queueDate: string; doctorId: string | null } | null
  receivedAt: string
  receivedBy: UserRef | null
  analysisStartedAt: string | null
  analysisStartedBy: UserRef | null
  readyAt: string | null
  readyBy: UserRef | null
  rejectedAt: string | null
  rejectReason: string | null
  labResultId: string | null
  replacesSampleId: string | null
  rejectionNotifiedAt: string | null
  disposal: { id: string; number: number; disposedAt: string } | null
  turnaroundMinutes: number | null
}
export type SampleObjectKind = 'WATER' | 'FOOD' | 'AIR' | 'SWAB' | 'STERILITY' | 'OTHER'
export interface ActSampleInput {
  kind: SampleObjectKind
  name: string
  samplingPoint: string | null
  manufacturer: string | null
  producedOn: string | null
  productionShift: string | null
  batchSize: string | null
  batchNumber: string | null
  amount: string | null
  documentNumber: string | null
  packaging: string | null
  normativeDocument: string | null
  purpose: string | null
  note: string | null
}
export interface SamplingActView {
  id: string
  actNumber: string
  organization: string
  objectName: string
  samples: (ActSampleInput & { id: string; barcode: string; status: SampleStatus; rejectReason: string | null; position: number })[]
}
export interface SamplingActListItem {
  id: string
  actNumber: string
  organization: string
  objectName: string
  sampledAt: string
  deliveredAt: string
  samples: Record<SampleStatus, number> & { total: number }
}
export interface ActOrganization {
  contractId: string
  contractNumber: string
  organization: string
}
export interface LabSampleSummary {
  dateFrom: string
  dateTo: string
  received: number
  byStatus: Record<SampleStatus, number>
  turnaround: { count: number; avgMinutes: number | null; medianMinutes: number | null; maxMinutes: number | null }
  open: { count: number; oldestReceivedAt: string | null }
  rejections: { reason: string; count: number }[]
}

// ───────────── structured results ─────────────
export type LabResultType = 'NUMBER' | 'TEXT' | 'OPTION'
export type LabReportStatus = 'DRAFT' | 'SUBMITTED' | 'APPROVED'
export type ResultFlag = 'N' | 'L' | 'H' | 'LL' | 'HH' | 'A'
export interface LabTestRange {
  id?: string
  gender: 'MALE' | 'FEMALE' | null
  ageFromMonths: number | null
  ageToMonths: number | null
  low: number | null
  high: number | null
  criticalLow: number | null
  criticalHigh: number | null
  normalText: string | null
  label: string | null
}
export interface LabTestView {
  id: string
  code: string
  name: string
  unit: string | null
  resultType: LabResultType
  options: string[]
  positiveAnswers: string[]
  decimals: number
  deltaPercent: number | null
  deltaAbsolute: number | null
  deltaDays: number | null
  deltaAnswer: boolean
  method: string | null
  sortOrder: number
  isActive: boolean
  ranges: LabTestRange[]
  services: { id: string; name: string }[]
}
export interface PreviousValue {
  reportId: string
  date: string
  valueNumeric: number | null
  valueText: string | null
  unit: string | null
  limits: { percent: number | null; absolute: number | null; answer: boolean } | null
}
export interface LabReportValueView {
  id: string
  testId: string
  testCode: string
  testName: string
  unit: string | null
  resultType: LabResultType
  options: string[]
  decimals: number
  valueNumeric: number | null
  valueText: string | null
  refLow: number | null
  refHigh: number | null
  refText: string | null
  flag: ResultFlag | null
  /** Only when one report is opened. */
  previous?: PreviousValue | null
}
export type SensitivityCategory = 'S' | 'I' | 'R'
export interface MicrobiologyCatalog {
  organisms: { id: string; name: string; isActive: boolean; isReportable: boolean; antibioticIds: string[] }[]
  antibiotics: { id: string; name: string; isActive: boolean }[]
}
export interface IsolateView {
  organismId: string
  organismName: string
  quantity: string | null
  note: string | null
  sensitivities: { antibioticId: string; antibioticName: string; zoneMm: number | null; mic: string | null; category: SensitivityCategory | null }[]
}
export interface LabReportView {
  id: string
  status: LabReportStatus
  title: string
  conclusion: string | null
  isPreliminary: boolean
  sensitivityStandard: string | null
  isolates: IsolateView[]
  preliminaries: { id: string; issuedAt: string; approvedBy: UserRef | null }[]
  /** ELISA / PCR runs the answers came from. */
  runs: { runId: string; runNumber: string; testId: string; assayName: string; kitLot: string | null; day: string; answer: string }[]
  external: ExternalSource[]
  critical: Pick<CriticalAlert, 'id' | 'state' | 'items' | 'events'> | null
  patient: LabPatientRef
  queueTicket: { id: string; ticketNumber: string; queueDate: string; doctorId: string | null } | null
  values: LabReportValueView[]
  abnormalCount: number
  createdBy: UserRef | null
  submittedAt: string | null
  submittedBy: UserRef | null
  approvedAt: string | null
  approvedBy: UserRef | null
  returnedAt: string | null
  returnReason: string | null
  labResultId: string | null
  createdAt: string
  updatedAt: string
}
export interface DynamicsSeries {
  testId: string
  code: string
  name: string
  unit: string | null
  resultType: LabResultType
  points: { reportId: string; date: string; value: number | null; text: string | null; flag: ResultFlag | null; refLow: number | null; refHigh: number | null }[]
}
export interface UnreleasedResultView {
  id: string
  title: string
  fileName: string
  ticketNumber: string | null
  createdBy: UserRef | null
  createdAt: string
  patient: LabPatientRef
}
export interface WorkloadRow {
  user: UserRef
  samplesReceived: number
  samplesAnalysed: number
  samplesReady: number
  avgTurnaroundMinutes: number | null
  resultsUploaded: number
  reportsSubmitted: number
  testsEntered: number
  reportsApproved: number
  activeDays: number
  testsPerDay: number | null
}

// ───────────── equipment and QC ─────────────
export type DueLevel = 0 | 1 | 2
export type EquipmentStatus = 'ACTIVE' | 'REPAIR' | 'DECOMMISSIONED'
export interface EquipmentView {
  id: string
  name: string
  model: string | null
  manufacturer: string | null
  serialNumber: string | null
  inventoryNumber: string | null
  departmentId: string | null
  department: { id: string; name: string } | null
  location: string | null
  commissionedOn: string | null
  status: EquipmentStatus
  verificationIntervalMonths: number | null
  lastVerifiedOn: string | null
  nextVerificationOn: string | null
  serviceIntervalMonths: number | null
  lastServicedOn: string | null
  nextServiceOn: string | null
  note: string | null
  verificationLevel: DueLevel
  serviceLevel: DueLevel
}
export type EquipmentEventType = 'VERIFICATION' | 'SERVICE' | 'REPAIR' | 'NOTE'
export interface EquipmentEventView {
  id: string
  type: EquipmentEventType
  doneOn: string
  validUntil: string | null
  documentNumber: string | null
  performedBy: string | null
  cost: number | null
  note: string | null
  createdBy: UserRef | null
  createdAt: string
}
export type QcStatus = 'OK' | 'WARNING' | 'REJECT'
export interface QcMaterialView {
  id: string
  equipment: { id: string; name: string; model: string | null } | null
  test: { id: string; code: string; name: string } | null
  analyte: string
  level: string
  lotNumber: string | null
  expiresOn: string | null
  unit: string | null
  targetMean: number
  targetSd: number
  isActive: boolean
  last: { measuredAt: string; value: number; z: number; status: QcStatus } | null
}
export interface QcResultView {
  id: string
  measuredAt: string
  value: number
  z: number
  status: QcStatus
  rules: string[]
  note: string | null
  correctiveAction: string | null
  createdBy: UserRef | null
}

// ---------- analysis stages ----------

export interface StageStopList {
  day: string
  services: { id: string; name: string; code: string; stages: { position: number; name: string }[] }[]
  lines: {
    id: string
    ticketNumber: string
    patient: string
    quantity: number
    service: { id: string; name: string; code: string }
    /** another laboratory does it: without a mark no stage is counted */
    sentOut: boolean
    /** null = every stage done */
    stop: { stage: number; reason: string | null; by: UserRef | null; at: string } | null
  }[]
}

// ───────────── test protocols of site samples ─────────────
export interface RequirementItem {
  testId: string
  testCode: string
  testName: string
  unit: string | null
  resultType: LabResultType
  low: number | null
  high: number | null
  text: string | null
}
export interface RequirementSetView {
  id: string
  kind: SampleObjectKind
  name: string
  objectDocument: string | null
  methodDocument: string | null
  isActive: boolean
  items: RequirementItem[]
  services: { serviceId: string; name: string; quantity: number }[]
}
/** A lab service with reagent norms or an analyzer, which can be counted for site samples. */
export interface LinkableService {
  id: string
  name: string
  code: string
  stages: { position: number; name: string }[]
}
export interface LinkedServiceRow {
  serviceId: string
  quantity: number
  /** last stage done, null = all */
  stage: number | null
}
export interface WaitingSample {
  id: string
  barcode: string
  kind: SampleObjectKind
  name: string
  organization: string
  actNumber: string
  receivedAt: string
}
export interface TestProtocolListItem {
  id: string
  protocolNumber: string | null
  status: LabReportStatus
  sample: { barcode: string; kind: SampleObjectKind; name: string; organization: string; actNumber: string }
  failed: number
  updatedAt: string
}
export interface ProtocolValueView {
  testId: string
  testName: string
  unit: string | null
  resultType: LabResultType
  options: string[]
  low: number | null
  high: number | null
  text: string | null
  value: string | null
  conforms: boolean | null
}
export interface TestProtocolView {
  id: string
  protocolNumber: string | null
  revision: number
  status: LabReportStatus
  sample: {
    id: string
    barcode: string
    receivedAt: string
    object: { kind: SampleObjectKind; name: string; samplingPoint: string | null }
    act: { id: string; actNumber: string; organization: string; objectName: string }
  }
  objectDocument: string | null
  methodDocument: string | null
  marking: string | null
  conditions: string | null
  testedFrom: string | null
  testedTo: string | null
  note: string | null
  values: ProtocolValueView[]
  external: ExternalSource[]
  services: (LinkedServiceRow & { name: string; code: string; day: string; stages: { position: number; name: string }[] })[]
  createdBy: UserRef | null
  submittedAt: string | null
  submittedBy: UserRef | null
  approvedAt: string | null
  approvedBy: UserRef | null
  returnReason: string | null
}
