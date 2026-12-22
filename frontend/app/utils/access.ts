import type { RouteMeta } from 'vue-router'
import type { ReportPeriod } from '~/types/api'
import type { useAuthStore } from '~/stores/auth'

/** Whether the signed-in user may open a page with this meta (shared by middleware, 403 handling and app-init). */
export function canAccessMeta(auth: ReturnType<typeof useAuthStore>, meta: RouteMeta): boolean {
  if (meta.superAdmin) return auth.isSuperAdmin
  if (meta.grantor) return auth.isSuperAdmin || auth.grantable.length > 0
  const { roles, permissions } = meta
  if (!roles && !permissions) return true
  if (roles && auth.hasRole(...roles)) return true
  if (permissions && (meta.shared ? auth.canShared(...permissions) : auth.can(...permissions))) return true
  return false
}

const PERIOD_PERMISSION = { daily: 'REPORTS_DAILY', weekly: 'REPORTS_DAILY', monthly: 'REPORTS_MONTHLY', yearly: 'REPORTS_YEARLY' } as const

/** Revenue periods the user may request (spec §3.5: daily/weekly, monthly, yearly each have their own permission). */
export function allowedPeriods(auth: ReturnType<typeof useAuthStore>): ReportPeriod[] {
  return (['daily', 'weekly', 'monthly', 'yearly'] as const).filter((p) => auth.can(PERIOD_PERMISSION[p]))
}
