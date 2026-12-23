type UserRef = { id: string; firstName: string; lastName: string } | null

export type ReferralState = 'SENT' | 'RECEIVED' | 'CANCELLED'
export interface ReferralSample {
  id: string
  barcode: string
  sampleType: string
  source: string
}
export interface ReferralView {
  id: string
  number: number
  state: ReferralState
  /** 0 when not overdue */
  overdueDays: number
  sample: ReferralSample
  destination: string
  tests: { id: string; code: string; name: string }[]
  request: string | null
  sentAt: string
  sentBy: UserRef
  dueOn: string
  carriedBy: string | null
  /** also done here, so its reagents are deducted */
  doneHere: boolean
  receivedAt: string | null
  receivedBy: UserRef
  documentNumber: string | null
  documentDate: string | null
  sampleReturned: boolean
  note: string | null
  cancelledAt: string | null
  cancelReason: string | null
}
export interface ReferralOptions {
  destinations: string[]
  tests: { id: string; code: string; name: string }[]
}
/** A test of a result that another laboratory did; without `receivedAt` the answer has not come. */
export interface ExternalSource {
  referralId: string
  referralNumber: number
  testId: string
  testName: string
  destination: string
  dueOn: string
  receivedAt: string | null
  documentNumber: string | null
  documentDate: string | null
}
