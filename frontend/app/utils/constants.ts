import type { PermissionCode, User } from '~/types/api'

export const STORAGE_KEYS = {
  /** Legacy: older versions kept the access token here; now it is in memory only. Removed on start. */
  accessToken: 'shifoxona.accessToken',
  /** Legacy: older versions kept the refresh token here; now it is an httpOnly cookie. Read once, then removed. */
  refreshToken: 'shifoxona.refreshToken',
  user: 'shifoxona.user',
  sidebarCollapsed: 'shifoxona.sidebarCollapsed',
  /** Branch the head office works in: a branch id or 'all'. */
  branch: 'shifoxona.branch',
  displaySound: 'shifoxona.displaySound',
} as const

/** Landing page for a user (spec §12): DOCTOR/KIOSK fixed, others by the first matching permission. */
export function homePathFor(user: User | null): string {
  if (!user) return '/login'
  if (user.role === 'DOCTOR') return '/doctor'
  if (user.role === 'KIOSK') return '/kiosk'
  if (user.role !== 'SUPER_ADMIN' && user.role !== 'STAFF') return '/profile' // unknown role (stale storage)
  const has = (c: PermissionCode) => user.role === 'SUPER_ADMIN' || (user.permissions ?? []).includes(c)
  const order: [PermissionCode, string][] = [
    ['REPORTS_DAILY', '/admin'],
    ['APPOINTMENTS_VIEW', '/registrar'],
    ['PAYMENTS_CREATE', '/registrar/checkout'],
    ['PAYMENTS_VIEW', '/admin/payments'],
    ['SAMPLES_VIEW', '/admin/laboratory'],
    ['SAMPLES_MANAGE', '/admin/laboratory'],
    ['LAB_DISPOSALS_ENTER', '/admin/laboratory'],
    ['LAB_REFERRALS_MANAGE', '/admin/laboratory'],
    ['LAB_REPORTS_ENTER', '/admin/laboratory'],
    ['LAB_REPORTS_APPROVE', '/admin/laboratory'],
    ['LAB_TESTS_MANAGE', '/admin/laboratory'],
    ['LAB_CRITICAL_ACKNOWLEDGE', '/admin/laboratory'],
    ['LAB_FINDINGS_MANAGE', '/admin/lab-registers'],
    ['LAB_JOURNALS_VIEW', '/admin/lab-registers'],
    ['MEDICAL_TEMPLATES_MANAGE', '/admin/note-templates'],
    ['HYGIENE_TRAINING_MANAGE', '/admin/hygiene-training'],
    ['HYGIENE_TRAINING_APPROVE', '/admin/hygiene-training'],
    ['REAGENTS_VIEW', '/admin/reagents'],
    ['REAGENTS_STOCK', '/admin/reagents'],
    ['REAGENTS_MANAGE', '/admin/reagents'],
    ['EQUIPMENT_VIEW', '/admin/equipment'],
    ['EQUIPMENT_MANAGE', '/admin/equipment'],
    ['TEMPERATURE_ENTER', '/admin/equipment'],
    ['QC_ENTER', '/admin/equipment'],
    ['QC_MANAGE', '/admin/equipment'],
    ['ANALYZER_COUNTS_ENTER', '/admin/lab-control'],
    ['CONTROL_REPORTS_VIEW', '/admin/lab-control'],
    ['REAGENT_NORMS_MANAGE', '/admin/lab-control'],
    ['INVENTORY_COUNT', '/admin/lab-control'],
    ['REAGENT_WRITEOFF_APPROVE', '/admin/lab-control'],
    ['CONTROL_RUNS_ENTER', '/admin/lab-control'],
    ['PATIENTS_VIEW', '/admin/patients'],
    ['SERVICES_VIEW', '/admin/services'],
    ['DOCTORS_VIEW', '/admin/doctors'],
    ['STAFF_VIEW', '/admin/staff'],
    ['DAY_CLOSE', '/admin/day-close'],
    ['DAY_REOPEN', '/admin/day-close'],
    ['CONTRACTS_VIEW', '/admin/org-contracts'],
    ['GUARANTEE_LETTERS_VIEW', '/admin/guarantee-letters'],
    ['GUARANTEE_LETTERS_UPLOAD', '/admin/guarantee-letters'],
    ['REPORTS_MONTHLY', '/admin/reports'],
    ['REPORTS_YEARLY', '/admin/reports'],
  ]
  return order.find(([code]) => has(code))?.[1] ?? '/profile'
}

export const DEFAULT_PAGE_SIZE = 20
export const PAGE_SIZE_OPTIONS = [10, 20, 50, 100]
export const SEARCH_DEBOUNCE_MS = 350
export const MAX_IMAGE_BYTES = 2 * 1024 * 1024
export const MAX_IMAGE_DIMENSION = 800
export const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp']
export const KIOSK_IDLE_MS = 60_000
export const KIOSK_SUCCESS_RESET_MS = 15_000
export const BOARD_POLL_MS = 15_000
export const DOCTOR_POLL_MS = 30_000
export const MAX_CHECKOUT_ITEMS = 20
export const ALL_FILTER = '__all__'

/** Select value meaning "no default doctor" (Nuxt UI selects cannot use an empty string). */
export const NO_DOCTOR = '__none__'

/** Upload limit of every file endpoint (backend MAX_UPLOAD_BYTES). */
export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024
/** `accept` lists of the file inputs (the backend checks extension, MIME and content again). */
export const DOCUMENT_ACCEPT = '.pdf,.doc,.docx,.xls,.xlsx,.jpg,.jpeg,.png,.webp'
export const CLIENT_LIST_ACCEPT = '.xlsx,.xls,.csv,.docx'
export const PATIENT_IMPORT_ACCEPT = '.xlsx,.xls,.csv'
/** Lab result: the analyser's PDF or a photo of the printout. */
export const RESULT_ACCEPT = '.pdf,.jpg,.jpeg,.png,.webp'
