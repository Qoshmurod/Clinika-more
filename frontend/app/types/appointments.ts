/** API types of advance booking. */
import type { Patient } from './api'

export type AppointmentStatus = 'BOOKED' | 'ARRIVED' | 'NO_SHOW' | 'CANCELLED'
export const APPOINTMENT_STATUSES: AppointmentStatus[] = ['BOOKED', 'ARRIVED', 'NO_SHOW', 'CANCELLED']

export interface Appointment {
  id: string
  branchId: string
  startsAt: string
  endsAt: string
  status: AppointmentStatus
  source: 'RECEPTION' | 'TELEGRAM'
  contactName: string
  contactPhone: string
  patient: Pick<Patient, 'id' | 'patientCode' | 'firstName' | 'lastName' | 'middleName' | 'birthDate'> | null
  doctor: { id: string; name: string; specialty: string; roomNumber: string }
  service: { id: string; name: string } | null
  note: string | null
  cancelReason: string | null
  confirmedAt: string | null
  createdBy: { id: string; firstName: string; lastName: string } | null
  createdAt: string
}

export interface BookableDoctor {
  id: string
  name: string
  specialty: string
  roomNumber: string
  online: boolean
  slotMinutes: number
  horizonDays: number
  services: { id: string; name: string; nameRu: string | null; durationMinutes: number }[]
}

export interface DaySlots {
  day: string
  /** Reception hours, null = day off. */
  hours: { start: string; end: string } | null
  lengthMinutes: number
  slots: { time: string; startsAt: string }[]
}

export interface BookingSettings {
  enabled: boolean
  online: boolean
  slotMinutes: number
  breakStart: string | null
  breakEnd: string | null
  horizonDays: number
}

export interface ScheduleException {
  doctorId: string
  day: string
  startTime: string | null
  endTime: string | null
  note: string | null
}

export interface BookingSettingsView {
  settings: BookingSettings
  exceptions: ScheduleException[]
  /** Bookings already made for the changed day that no longer fit. */
  affected?: number
}
