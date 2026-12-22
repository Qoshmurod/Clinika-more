import { Role } from '../../../common/constants/enums';
import { hasAnyPermission } from '../../../common/permissions/effective-permissions';
import { AuthUser } from '../../../common/types/auth.types';
import { QueueCommand } from './queue-state-machine';

/** Commands that open / close the medical visit (ruling R1): the doctor of the ticket or the super admin only. */
export const VISIT_COMMANDS: readonly QueueCommand[] = [QueueCommand.START, QueueCommand.COMPLETE];

const ownTicket = (user: AuthUser, ticketDoctorId: string | null): boolean => !!user.doctorId && user.doctorId === ticketDoctorId;

/**
 * Who may run a queue command on a ticket. Start / complete: super admin, or a DOCTOR account on its own ticket —
 * `APPOINTMENTS_MANAGE` is not enough (the reception does not run visits). Call / skip / requeue / cancel / transfer:
 * `APPOINTMENTS_MANAGE` (super admin included) or the doctor's own ticket.
 */
export const canRunQueueCommand = (user: AuthUser, command: QueueCommand, ticketDoctorId: string | null): boolean => {
  if (VISIT_COMMANDS.includes(command)) return user.isSuperAdmin || (user.role === Role.DOCTOR && ownTicket(user, ticketDoctorId));
  if (command === QueueCommand.RESTORE) return hasAnyPermission(user, ['QUEUE_RESTORE']);
  return hasAnyPermission(user, ['APPOINTMENTS_MANAGE']) || ownTicket(user, ticketDoctorId);
};
