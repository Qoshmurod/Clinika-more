type UserRef = { id: string; firstName: string; lastName: string } | null

export type CriticalState = 'OPEN' | 'ACKNOWLEDGED' | 'WITHDRAWN'
export interface CriticalItem {
  testId: string
  name: string
  value: number
  unit: string | null
  flag: 'LL' | 'HH'
  limit: number
}
export interface CriticalEvent {
  id: string
  kind: 'TELEGRAM' | 'INFORMED' | 'ACKNOWLEDGED'
  recipient: string | null
  channel: string | null
  note: string | null
  happenedAt: string
  createdBy: UserRef
}
export interface CriticalAlert {
  id: string
  branchId: string
  state: CriticalState
  title: string
  items: CriticalItem[]
  labReportId: string | null
  patient: { id: string; patientCode: string; firstName: string; lastName: string; middleName: string | null; birthDate: string | null; phone: string | null }
  raisedAt: string
  changedAt: string
  enteredBy: UserRef
  events: CriticalEvent[]
  withdrawnAt: string | null
  withdrawReason: string | null
}
