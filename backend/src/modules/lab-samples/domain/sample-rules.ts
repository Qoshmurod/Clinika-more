import { Role } from '../../../common/constants/enums';
import { hasAnyPermission } from '../../../common/permissions/effective-permissions';
import { PermissionCode } from '../../../common/permissions/permissions.catalog';

export const SAMPLE_STATUSES = ['RECEIVED', 'IN_ANALYSIS', 'READY', 'REJECTED'] as const;
export type SampleStatus = (typeof SAMPLE_STATUSES)[number];

/** Moves a laborant may make; `undo` moves (back one step) need SAMPLES_MANAGE. */
const FORWARD: Record<SampleStatus, SampleStatus[]> = {
  RECEIVED: ['IN_ANALYSIS', 'READY', 'REJECTED'],
  IN_ANALYSIS: ['READY', 'REJECTED'],
  READY: [],
  REJECTED: [],
};
const UNDO: Record<SampleStatus, SampleStatus[]> = {
  RECEIVED: [],
  IN_ANALYSIS: ['RECEIVED'],
  READY: ['IN_ANALYSIS'],
  REJECTED: ['RECEIVED'],
};

export type TransitionCheck = 'ok' | 'same' | 'not-allowed' | 'needs-manage';

export const checkTransition = (from: SampleStatus, to: SampleStatus, canManage: boolean): TransitionCheck => {
  if (from === to) return 'same';
  if (FORWARD[from].includes(to)) return 'ok';
  if (UNDO[from].includes(to)) return canManage ? 'ok' : 'needs-manage';
  return 'not-allowed';
};

export interface SampleTimes {
  status: SampleStatus;
  analysisStartedAt: Date | null;
  analysisStartedById: string | null;
  readyAt: Date | null;
  readyById: string | null;
  rejectedAt: Date | null;
  rejectReason: string | null;
}

/** The time fields after a move to `to` at `now` by `userId`: entering a step stamps it, going back clears it. */
export const timesAfter = (current: SampleTimes, to: SampleStatus, now: Date, userId: string, reason: string | null): SampleTimes => {
  const next: SampleTimes = { ...current, status: to };
  if (to === 'RECEIVED') {
    next.analysisStartedAt = null;
    next.analysisStartedById = null;
  }
  if (to === 'IN_ANALYSIS' && !next.analysisStartedAt) {
    next.analysisStartedAt = now;
    next.analysisStartedById = userId;
  }
  if (to === 'READY') {
    next.readyAt = now;
    next.readyById = userId;
  } else {
    next.readyAt = null;
    next.readyById = null;
  }
  if (to === 'REJECTED') {
    next.rejectedAt = now;
    next.rejectReason = reason;
  } else {
    next.rejectedAt = null;
    next.rejectReason = null;
  }
  return next;
};

/** `N` + yymmdd + 4-digit daily sequence, e.g. N2612190001. Printable ASCII for Code 128. */
export const formatSampleBarcode = (day: string, seq: number): string => `N${day.slice(2).replace(/-/g, '')}${String(seq).padStart(4, '0')}`;

export const SAMPLE_BARCODE = /^N\d{10,12}$/;

/** Turnaround minutes between receipt and ready, rounded down. */
export const turnaroundMinutes = (receivedAt: Date, readyAt: Date | null): number | null =>
  readyAt ? Math.max(0, Math.floor((readyAt.getTime() - receivedAt.getTime()) / 60_000)) : null;

export interface SampleActor {
  role: Role;
  doctorId: string | null;
  isSuperAdmin: boolean;
  permissions: readonly PermissionCode[];
}

export const canManageSamples = (user: SampleActor): boolean => hasAnyPermission(user, ['SAMPLES_MANAGE']);
export const canViewAllSamples = (user: SampleActor): boolean =>
  hasAnyPermission(user, ['SAMPLES_VIEW', 'SAMPLES_MANAGE', 'LAB_RESULTS_VIEW', 'LAB_RESULTS_MANAGE']);

/** SAMPLES_MANAGE works on any sample; a doctor (laborant) only on samples of a visit of their own queue. */
export const canWorkOnSample = (user: SampleActor, ticket: { doctorId: string | null } | null): boolean => {
  if (canManageSamples(user)) return true;
  return user.role === Role.DOCTOR && !!user.doctorId && !!ticket && ticket.doctorId === user.doctorId;
};
