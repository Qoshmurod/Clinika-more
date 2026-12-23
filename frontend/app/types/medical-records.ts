/** API types of the medical record. */
import type { Patient, VisitStatus } from './api'

export const NOTE_FIELDS = ['complaint', 'anamnesis', 'findings', 'diagnosis', 'diagnosisCode', 'recommendations'] as const
export type NoteField = (typeof NOTE_FIELDS)[number]

export type NoteForm = Record<NoteField, string>
export const emptyNote = (): NoteForm => ({ complaint: '', anamnesis: '', findings: '', diagnosis: '', diagnosisCode: '', recommendations: '' })
export const isDiagnosisCode = (v: string) => /^[A-Z]\d{2}(\.\d{1,2})?$/i.test(v.trim())

export interface MedicalNote extends Record<NoteField, string | null> {
  id: string
  status: 'DRAFT' | 'SIGNED'
  version: number
  signedAt: string | null
  signedBy: string | null
  updatedAt: string
  addenda: { id: string; text: string; author: string; createdAt: string }[]
}

export interface NoteTemplate extends Record<NoteField, string | null> {
  id: string
  name: string
  /** null = every department */
  departmentId: string | null
}

export interface NoteDraft {
  ticketId: string
  ticketNumber: string
  startedAt: string
  updatedAt: string
  patient: Pick<Patient, 'id' | 'patientCode' | 'firstName' | 'lastName' | 'middleName'>
}

export interface RecordEntry {
  visitId: string
  ticketId: string
  status: VisitStatus
  startedAt: string
  endedAt: string | null
  doctor: { id: string; name: string; specialty: string }
  department: { id: string; name: string; nameRu: string | null } | null
  services: string[]
  /** false: a visit of another department, without its text. */
  readable: boolean
  draft: boolean
  note: MedicalNote | null
  legacy: { complaint: string | null; diagnosis: string | null; notes: string | null } | null
  canAddAddendum: boolean
}
