import type { SampleStatus } from '~/types/lab'

type UserRef = { id: string; firstName: string; lastName: string } | null

export type DisposalState = 'WAITING' | 'DONE' | 'CANCELLED'
export type DisposalItemKind = 'SAMPLE' | 'CULTURE' | 'OTHER'
export interface DisposalView {
  id: string
  number: number
  state: DisposalState
  disposedAt: string
  method: string
  conditions: string | null
  equipment: { id: string; name: string; inventoryNumber: string | null } | null
  performedBy: string | null
  note: string | null
  items: { id: string; kind: DisposalItemKind; sample: { id: string; barcode: string; sampleType: string } | null; name: string | null; quantity: string | null }[]
  createdBy: UserRef
  createdAt: string
  confirmedBy: UserRef
  confirmedAt: string | null
  cancelledBy: UserRef
  cancelledAt: string | null
  cancelReason: string | null
}
export interface DisposalCandidate {
  id: string
  barcode: string
  sampleType: string
  status: SampleStatus
  finishedAt: string
}
export interface DisposalOptions {
  methods: { method: string; conditions: string | null }[]
  equipment: { id: string; name: string; inventoryNumber: string | null }[]
  needsConfirmation: boolean
}
