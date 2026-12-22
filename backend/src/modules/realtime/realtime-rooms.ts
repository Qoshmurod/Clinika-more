import { WS_ROOMS } from '../../common/constants/app.constants';
import { Role } from '../../common/constants/enums';
import { PermissionCode } from '../../common/permissions/permissions.catalog';

/**
 * Rooms an authenticated socket joins (spec §3.8): its user room, one `perm:<CODE>` room per effective permission and —
 * only for a DOCTOR account (M9) — `doctor:<id>` of its profile. A STAFF / SUPER_ADMIN account with a leftover doctor
 * profile row (type changed later) must not hear that doctor's queue.
 */
export const roomsFor = (user: { id: string; role: Role; doctor?: { id: string } | null }, permissions: readonly PermissionCode[]): string[] => {
  const rooms = [WS_ROOMS.user(user.id), ...permissions.map(WS_ROOMS.perm)];
  if (user.role === Role.DOCTOR && user.doctor) rooms.push(WS_ROOMS.doctor(user.doctor.id));
  return rooms;
};
