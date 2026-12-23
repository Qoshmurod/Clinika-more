import type { LabReportStatus } from '~/types/lab'

type UserRef = { id: string; firstName: string; lastName: string } | null

export interface HygieneProgram {
  id: string
  name: string
  audience: string | null
  hours: number | null
  passPercent: number | null
  validityMonths: number | null
  certificateTitle: string | null
  certificateText: string | null
  isActive: boolean
}

export interface HygieneGroupListItem {
  id: string
  groupNumber: string
  programName: string
  organization: string | null
  startsOn: string
  endsOn: string
  status: LabReportStatus
  participants: number
  passed: number
}

export interface HygieneParticipantInput {
  fullName: string
  birthDate: string | null
  job: string | null
  attended: boolean
  correct: number | null
  total: number | null
  passed: boolean | null
}

export interface HygieneParticipant extends HygieneParticipantInput {
  id: string
  certificateNumber: string | null
  issuedOn: string | null
  validUntil: string | null
  revokedAt: string | null
  revokeReason: string | null
}

export interface HygieneGroupView {
  id: string
  groupNumber: string
  programId: string
  programName: string
  hours: number | null
  passPercent: number | null
  contractId: string | null
  organization: string | null
  trainerName: string
  startsOn: string
  endsOn: string
  note: string | null
  status: LabReportStatus
  submittedAt: string | null
  submittedBy: UserRef
  approvedAt: string | null
  approvedBy: UserRef
  returnReason: string | null
  participants: HygieneParticipant[]
}

export type CertificateState = 'VALID' | 'EXPIRING' | 'EXPIRED' | 'REVOKED'

export interface HygieneCertificate {
  id: string
  groupId: string
  certificateNumber: string
  fullName: string
  job: string | null
  organization: string | null
  programName: string
  issuedOn: string
  validUntil: string | null
  state: CertificateState
  revokeReason: string | null
}
