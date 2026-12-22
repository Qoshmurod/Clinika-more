import { Role } from '../../../common/constants/enums';
import { PermissionCode } from '../../../common/permissions/permissions.catalog';
import { AuthUser } from '../../../common/types/auth.types';
import { canRunQueueCommand } from './queue-access';
import { QueueCommand } from './queue-state-machine';

const user = (role: Role, permissions: PermissionCode[] = [], doctorId: string | null = null): AuthUser => ({
  id: 'u',
  login: 'u',
  role,
  firstName: 'A',
  lastName: 'B',
  mustChangePassword: false, branchId: null,
  doctorId,
  isSuperAdmin: role === Role.SUPER_ADMIN,
  permissions,
  grantable: [],
  roleId: null,
  roleName: null,
});

const superAdmin = user(Role.SUPER_ADMIN);
const registrar = user(Role.STAFF, ['APPOINTMENTS_VIEW', 'APPOINTMENTS_MANAGE']);
const doctor = user(Role.DOCTOR, [], 'd1');
const managingDoctor = user(Role.DOCTOR, ['APPOINTMENTS_MANAGE'], 'd1');
/** A staff account that still has an (old) doctor profile row. */
const staffWithProfile = user(Role.STAFF, ['APPOINTMENTS_MANAGE'], 'd1');

describe('canRunQueueCommand (ruling R1)', () => {
  const visit = [QueueCommand.START, QueueCommand.COMPLETE];
  const desk = [QueueCommand.CALL, QueueCommand.SKIP, QueueCommand.REQUEUE, QueueCommand.CANCEL, QueueCommand.TRANSFER];

  it.each(visit)('%s: super admin on any ticket, a doctor only on their own', (command) => {
    expect(canRunQueueCommand(superAdmin, command, 'd2')).toBe(true);
    expect(canRunQueueCommand(doctor, command, 'd1')).toBe(true);
    expect(canRunQueueCommand(doctor, command, 'd2')).toBe(false);
    expect(canRunQueueCommand(doctor, command, null)).toBe(false);
  });

  it.each(visit)('%s: APPOINTMENTS_MANAGE is not enough (staff / another doctor)', (command) => {
    expect(canRunQueueCommand(registrar, command, 'd1')).toBe(false);
    expect(canRunQueueCommand(managingDoctor, command, 'd2')).toBe(false);
    expect(canRunQueueCommand(staffWithProfile, command, 'd1')).toBe(false);
  });

  it.each(desk)('%s: APPOINTMENTS_MANAGE or the own ticket', (command) => {
    expect(canRunQueueCommand(registrar, command, 'd2')).toBe(true);
    expect(canRunQueueCommand(managingDoctor, command, 'd2')).toBe(true);
    expect(canRunQueueCommand(superAdmin, command, 'd2')).toBe(true);
    expect(canRunQueueCommand(doctor, command, 'd1')).toBe(true);
    expect(canRunQueueCommand(doctor, command, 'd2')).toBe(false);
    expect(canRunQueueCommand(user(Role.STAFF, ['APPOINTMENTS_VIEW']), command, 'd1')).toBe(false);
  });
});
