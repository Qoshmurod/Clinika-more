import type { NavigationMenuItem } from '@nuxt/ui'
import type { RouteLocationRaw } from 'vue-router'

interface NavEntry {
  key: string
  /** i18n key (literal so scripts/check-i18n.mjs sees it). */
  label: string
  icon: string
  to: RouteLocationRaw
  show: () => boolean
  exact?: boolean
  external?: boolean
}

/** Permission-based sidebar (spec §12). Groups are separated by a divider; empty groups are dropped. */
export function useNavMenu(onSelect?: () => void) {
  const auth = useAuthStore()
  const displayLink = useDisplayLink()
  const { t } = useI18n()

  const groups = (): NavEntry[][] => [
    // DOCTOR's cabinet comes first
    [
      { key: 'cabinet', label: 'nav.cabinet', icon: 'i-lucide-stethoscope', to: '/doctor', show: () => auth.hasRole('DOCTOR') },
      {
        key: 'laboratory',
        label: 'nav.laboratory',
        icon: 'i-lucide-test-tubes',
        to: '/admin/laboratory',
        show: () => auth.can('SAMPLES_VIEW', 'SAMPLES_MANAGE', 'LAB_DISPOSALS_ENTER', 'LAB_REFERRALS_MANAGE', 'LAB_REPORTS_ENTER', 'LAB_REPORTS_APPROVE', 'LAB_TESTS_MANAGE', 'LAB_CRITICAL_ACKNOWLEDGE'),
      },
      { key: 'labRegisters', label: 'nav.labRegisters', icon: 'i-lucide-notebook-text', to: '/admin/lab-registers', show: () => auth.can('LAB_FINDINGS_MANAGE', 'LAB_JOURNALS_VIEW') },
      { key: 'hygieneTraining', label: 'nav.hygieneTraining', icon: 'i-lucide-graduation-cap', to: '/admin/hygiene-training', show: () => auth.can('HYGIENE_TRAINING_MANAGE', 'HYGIENE_TRAINING_APPROVE') },
    ],
    [{ key: 'dashboard', label: 'nav.dashboard', icon: 'i-lucide-layout-dashboard', to: '/admin', exact: true, show: () => auth.can('REPORTS_DAILY') }],
    [
      { key: 'requests', label: 'nav.requests', icon: 'i-lucide-inbox', to: '/registrar', exact: true, show: () => auth.can('APPOINTMENTS_VIEW') },
      { key: 'appointments', label: 'nav.appointments', icon: 'i-lucide-calendar-clock', to: '/admin/appointments', show: () => auth.can('APPOINTMENTS_VIEW', 'APPOINTMENTS_MANAGE') },
      { key: 'newRegistration', label: 'nav.newRegistration', icon: 'i-lucide-clipboard-plus', to: '/registrar/checkout', show: () => auth.can('PAYMENTS_CREATE') },
      { key: 'queues', label: 'nav.queues', icon: 'i-lucide-list-ordered', to: '/admin/queues', show: () => auth.can('APPOINTMENTS_VIEW') },
    ],
    [
      { key: 'payments', label: 'nav.payments', icon: 'i-lucide-wallet', to: '/admin/payments', show: () => auth.can('PAYMENTS_VIEW') },
      { key: 'dayClose', label: 'nav.dayClose', icon: 'i-lucide-calendar-check', to: '/admin/day-close', show: () => auth.can('DAY_CLOSE', 'DAY_REOPEN') },
      { key: 'contracts', label: 'nav.contracts', icon: 'i-lucide-file-signature', to: '/admin/contracts', show: () => auth.can('PAYMENTS_VIEW') },
    ],
    [{ key: 'patients', label: 'nav.patients', icon: 'i-lucide-users', to: '/admin/patients', show: () => auth.can('PATIENTS_VIEW') }],
    [
      { key: 'orgContracts', label: 'nav.orgContracts', icon: 'i-lucide-handshake', to: '/admin/org-contracts', show: () => auth.can('CONTRACTS_VIEW') },
      {
        key: 'guaranteeLetters',
        label: 'nav.guaranteeLetters',
        icon: 'i-lucide-file-check',
        to: '/admin/guarantee-letters',
        show: () => auth.can('GUARANTEE_LETTERS_VIEW', 'GUARANTEE_LETTERS_UPLOAD'),
      },
    ],
    [
      {
        key: 'reagents',
        label: 'nav.reagents',
        icon: 'i-lucide-flask-conical',
        to: '/admin/reagents',
        show: () => auth.can('REAGENTS_VIEW', 'REAGENTS_STOCK', 'REAGENTS_MANAGE'),
      },
      { key: 'equipment', label: 'nav.equipment', icon: 'i-lucide-microscope', to: '/admin/equipment', show: () => auth.can('EQUIPMENT_VIEW', 'EQUIPMENT_MANAGE', 'TEMPERATURE_ENTER', 'QC_ENTER', 'QC_MANAGE') },
      {
        key: 'labControl',
        label: 'nav.labControl',
        icon: 'i-lucide-shield-check',
        to: '/admin/lab-control',
        show: () => auth.can('ANALYZER_COUNTS_ENTER', 'CONTROL_REPORTS_VIEW', 'REAGENT_NORMS_MANAGE', 'INVENTORY_COUNT', 'REAGENT_WRITEOFF_APPROVE', 'CONTROL_RUNS_ENTER'),
      },
    ],
    [
      { key: 'staff', label: 'nav.staff', icon: 'i-lucide-id-card', to: '/admin/staff', show: () => auth.can('STAFF_VIEW') },
      { key: 'doctors', label: 'nav.doctors', icon: 'i-lucide-stethoscope', to: '/admin/doctors', show: () => auth.can('DOCTORS_VIEW') },
      { key: 'departments', label: 'nav.departments', icon: 'i-lucide-building-2', to: '/admin/departments', show: () => auth.can('SERVICES_VIEW') },
      { key: 'services', label: 'nav.services', icon: 'i-lucide-clipboard-list', to: '/admin/services', show: () => auth.can('SERVICES_VIEW') },
      { key: 'noteTemplates', label: 'nav.noteTemplates', icon: 'i-lucide-file-text', to: '/admin/note-templates', show: () => auth.canShared('MEDICAL_TEMPLATES_MANAGE') },
      { key: 'servicePackages', label: 'nav.servicePackages', icon: 'i-lucide-package', to: '/admin/service-packages', show: () => auth.can('SERVICES_VIEW') },
    ],
    [
      { key: 'feedback', label: 'nav.feedback', icon: 'i-lucide-star', to: '/admin/feedback', show: () => auth.can('FEEDBACK_VIEW') },
      { key: 'reports', label: 'nav.reports', icon: 'i-lucide-chart-column', to: '/admin/reports', show: () => auth.can('REPORTS_DAILY', 'REPORTS_MONTHLY', 'REPORTS_YEARLY') },
      { key: 'audit', label: 'nav.audit', icon: 'i-lucide-history', to: '/admin/audit', show: () => auth.isSuperAdmin },
      { key: 'loginHistory', label: 'nav.loginHistory', icon: 'i-lucide-log-in', to: '/admin/login-history', show: () => auth.can('STAFF_VIEW') },
    ],
    [
      { key: 'branches', label: 'nav.branches', icon: 'i-lucide-hospital', to: '/admin/branches', show: () => auth.isSuperAdmin },
      { key: 'roles', label: 'nav.roles', icon: 'i-lucide-shield-user', to: '/admin/roles', show: () => auth.isSuperAdmin },
      // a delegate (non-empty `grantable`) may also open it
      { key: 'permissions', label: 'nav.permissions', icon: 'i-lucide-key-round', to: '/admin/permissions', show: () => auth.isSuperAdmin || auth.grantable.length > 0 },
      { key: 'website', label: 'nav.website', icon: 'i-lucide-globe', to: '/admin/website', show: () => auth.canShared('WEBSITE_MANAGE', 'WEBSITE_SETTINGS') },
      { key: 'settings', label: 'nav.settings', icon: 'i-lucide-settings', to: '/admin/settings', show: () => auth.isSuperAdmin },
    ],
    [
      { key: 'profile', label: 'nav.profile', icon: 'i-lucide-user-round', to: '/profile', show: () => !!auth.user },
      { key: 'display', label: 'nav.display', icon: 'i-lucide-monitor', to: displayLink.value, external: true, show: () => auth.role !== 'KIOSK' },
    ],
  ]

  return computed<NavigationMenuItem[][]>(() =>
    groups()
      .map((g) =>
        g
          .filter((e) => e.show())
          .map((e): NavigationMenuItem => ({
            label: t(e.label),
            icon: e.icon,
            to: e.to,
            exact: e.exact,
            target: e.external ? '_blank' : undefined,
            onSelect,
          })),
      )
      .filter((g) => g.length > 0),
  )
}
