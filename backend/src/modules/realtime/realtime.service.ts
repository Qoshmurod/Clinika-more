import { Injectable, Logger } from '@nestjs/common';
import { currentBranchId } from '../../common/branch-scope/branch-scope';
import { WS_EVENTS, WS_ROOMS } from '../../common/constants/app.constants';
import { PermissionCode } from '../../common/permissions/permissions.catalog';
import { RealtimeGateway } from './realtime.gateway';
import {
  KioskNewEvent,
  KioskUpdatedEvent,
  LabCriticalEvent,
  PaymentUpdatedEvent,
  QueueCalledEvent,
  QueueUpdatedEvent,
} from './realtime.types';

/** Spec §3.8: who hears which event — in the branch of the change, and in the head office. */
const permRooms = (code: PermissionCode, branchId: string): string[] => [WS_ROOMS.perm(code, branchId), WS_ROOMS.perm(code, null)];

/** Domain-level facade over the gateway — services never touch socket.io directly. */
@Injectable()
export class RealtimeService {
  private readonly logger = new Logger(RealtimeService.name);

  constructor(private readonly gateway: RealtimeGateway) {}

  /** Changes always run in one branch (BranchScopeGuard), so the scope says whose event it is. */
  private emit(rooms: (branchId: string) => string[], event: string, payload: object): void {
    if (!this.gateway.server) return;
    const branchId = currentBranchId();
    if (!branchId) {
      this.logger.warn(`${event} without a branch — not sent`);
      return;
    }
    this.gateway.server.to(rooms(branchId)).emit(event, { ...payload, branchId });
  }

  /**
   * After an account, its role or its permissions changed (call after the commit): open sockets lose or gain rooms, and
   * those of an inactive account are closed. Never fails the change itself.
   */
  async usersChanged(userIds: string[]): Promise<void> {
    for (const id of userIds) {
      try {
        await this.gateway.syncUser(id);
      } catch (error) {
        this.logger.error(`Cannot refresh the sockets of user ${id}: ${(error as Error).message}`);
        this.gateway.disconnectUser(id);
      }
    }
  }

  /** Sessions were revoked (password reset): the open sockets end too. */
  userSignedOut(userId: string): void {
    this.gateway.disconnectUser(userId);
  }

  private queueRooms(branchId: string, doctorId: string | null): string[] {
    const rooms = [WS_ROOMS.board(branchId), ...permRooms('APPOINTMENTS_VIEW', branchId)];
    if (doctorId) rooms.push(WS_ROOMS.doctor(doctorId));
    return rooms;
  }

  queueUpdated(event: QueueUpdatedEvent): void {
    this.emit((b) => this.queueRooms(b, event.doctorId), WS_EVENTS.QUEUE_UPDATED, event);
  }

  queueCalled(event: QueueCalledEvent): void {
    this.emit((b) => this.queueRooms(b, event.doctorId), WS_EVENTS.QUEUE_CALLED, event);
  }

  kioskNew(event: KioskNewEvent): void {
    this.emit((b) => permRooms('APPOINTMENTS_VIEW', b), WS_EVENTS.KIOSK_NEW, event);
  }

  kioskUpdated(event: KioskUpdatedEvent): void {
    this.emit((b) => permRooms('APPOINTMENTS_VIEW', b), WS_EVENTS.KIOSK_UPDATED, event);
  }

  paymentUpdated(event: PaymentUpdatedEvent): void {
    this.emit((b) => permRooms('PAYMENTS_VIEW', b), WS_EVENTS.PAYMENT_UPDATED, event);
  }

  labCritical(event: LabCriticalEvent, doctorId: string | null): void {
    this.emit((b) => [...permRooms('LAB_CRITICAL_ACKNOWLEDGE', b), ...(doctorId ? [WS_ROOMS.doctor(doctorId)] : [])], WS_EVENTS.LAB_CRITICAL, event);
  }
}
