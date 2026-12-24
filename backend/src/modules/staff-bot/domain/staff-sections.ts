import { hasAnyPermission } from '../../../common/permissions/effective-permissions';
import { AuthUser } from '../../../common/types/auth.types';
import { STAFF_SECTIONS, StaffSection } from '../staff-bot.texts';

/** The same rights as the page each section repeats; checked on every request, not only when the menu is drawn. */
const ALLOWED: Record<StaffSection, (user: AuthUser) => boolean> = {
  queue: (u) => !!u.doctorId,
  bookings: (u) => !!u.doctorId,
  report: (u) => hasAnyPermission(u, ['REPORTS_DAILY']),
  lab: (u) => hasAnyPermission(u, ['LAB_CRITICAL_ACKNOWLEDGE', 'LAB_REPORTS_ENTER', 'LAB_REPORTS_APPROVE']),
  reagents: (u) => hasAnyPermission(u, ['REAGENTS_VIEW', 'REAGENTS_STOCK', 'REAGENTS_MANAGE']),
};

export const canOpen = (user: AuthUser, section: StaffSection): boolean => ALLOWED[section](user);
export const sectionsOf = (user: AuthUser): StaffSection[] => STAFF_SECTIONS.filter((s) => canOpen(user, s));

/** Who is told about a critical result: those who acknowledge them, and the doctor of the visit. */
export const hearsCritical = (user: AuthUser, alert: { branchId: string; doctorId: string | null }): boolean =>
  (user.branchId === null || user.branchId === alert.branchId) &&
  (hasAnyPermission(user, ['LAB_CRITICAL_ACKNOWLEDGE']) || (!!user.doctorId && user.doctorId === alert.doctorId));
