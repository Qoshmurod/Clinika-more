import { Role } from '../../../common/constants/enums';
import { hasAnyPermission } from '../../../common/permissions/effective-permissions';
import { PermissionCode } from '../../../common/permissions/permissions.catalog';
import type { LabReportStatus } from '../entities/lab-report.entity';

export interface ReportActor {
  id: string;
  role: Role;
  doctorId: string | null;
  isSuperAdmin: boolean;
  permissions: readonly PermissionCode[];
}

/** LAB_REPORTS_ENTER enters for any patient; a doctor (laborant) only for a visit of their own queue. */
export const canEnterReport = (user: ReportActor, ticket: { doctorId: string | null } | null): boolean => {
  if (hasAnyPermission(user, ['LAB_REPORTS_ENTER'])) return true;
  return user.role === Role.DOCTOR && !!user.doctorId && !!ticket && ticket.doctorId === user.doctorId;
};

export const canApproveReports = (user: ReportActor): boolean => hasAnyPermission(user, ['LAB_REPORTS_APPROVE']);

/** Two different people check a result: the one who sent it for approval cannot approve it (super admin may). */
export const approverAllowed = (user: ReportActor, submittedById: string | null): boolean => user.isSuperAdmin || !submittedById || submittedById !== user.id;

export type ReportCommand = 'save' | 'submit' | 'return' | 'approve' | 'revoke' | 'delete';

const FROM: Record<ReportCommand, LabReportStatus[]> = {
  save: ['DRAFT'],
  submit: ['DRAFT'],
  return: ['SUBMITTED'],
  approve: ['SUBMITTED'],
  revoke: ['APPROVED'],
  delete: ['DRAFT'],
};

export const commandAllowed = (status: LabReportStatus, command: ReportCommand): boolean => FROM[command].includes(status);
