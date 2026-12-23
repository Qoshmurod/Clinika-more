type UserRef = { id: string; firstName: string; lastName: string } | null

export type RunMethod = 'ELISA' | 'PCR'
export type RunStatus = 'DRAFT' | 'COMPLETED' | 'CANCELLED'
export type WellOutcome = 'POSITIVE' | 'NEGATIVE' | 'GREY' | 'INVALID'
export type TransferSkip = 'REPEAT' | 'SITE' | 'HAS_VALUE' | 'REPORT_CLOSED'

export interface ControlRule {
  code: string
  name: string
  wells: number
  detected: boolean | null
  min: number | null
  max: number | null
}
export interface RunRules {
  method: RunMethod
  controls: ControlRule[]
  cutoffControl: string | null
  cutoffFactor: number | null
  cutoffConstant: number | null
  positiveWhen: 'ABOVE' | 'BELOW'
  greyFrom: number | null
  greyTo: number | null
  ctPositive: number | null
  ctGrey: number | null
  internalControlMax: number | null
  positiveAnswer: string
  negativeAnswer: string
  greyAnswer: string | null
}
export interface Assay {
  id: string
  name: string
  isActive: boolean
  instruction: string | null
  test: { id: string; code: string; name: string }
  reagent: { id: string; name: string } | null
  rules: RunRules
  lots: { lotNumber: string | null; expiresOn: string }[]
}
export interface RunOptions {
  tests: { id: string; code: string; name: string; answers: string[] | null }[]
  reagents: { id: string; name: string }[]
  equipment: { id: string; name: string }[]
}
export interface RunSample {
  id: string
  barcode: string
  sampleType: string
  receivedAt: string
  patient: { id: string; patientCode: string; firstName: string; lastName: string; middleName: string | null } | null
  site: { organization: string; name: string } | null
}
export interface RunWell {
  position: string
  controlCode: string | null
  sample: RunSample | null
  value: number | null
  noSignal: boolean
  internalControl: number | null
  ratio: number | null
  outcome: WellOutcome | null
  answer: string | null
  reportId: string | null
  transferSkip: TransferSkip | null
}
export interface RunListItem {
  id: string
  runNumber: string
  assayId: string
  assayName: string
  testName: string
  method: RunMethod
  day: string
  kitLot: string | null
  status: RunStatus
  isValid: boolean | null
  samples: number
  positive: number
}
export interface RunView {
  id: string
  runNumber: string
  assayId: string
  assayName: string
  testId: string
  testName: string
  rules: RunRules
  day: string
  kitLot: string | null
  kitExpiresOn: string | null
  equipmentId: string | null
  equipmentName: string | null
  note: string | null
  status: RunStatus
  isValid: boolean | null
  cutoff: number | null
  problems: { code: 'CONTROL_MISSING' | 'CONTROL_OUT' | 'CUTOFF'; control: string | null; position: string | null }[]
  completedAt: string | null
  completedBy: UserRef
  createdBy: UserRef
  cancelledAt: string | null
  cancelledBy: UserRef
  cancelReason: string | null
  wells: RunWell[]
}
