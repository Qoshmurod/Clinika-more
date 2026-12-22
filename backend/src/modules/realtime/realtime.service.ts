import { Injectable, Logger } from '@nestjs/common';
import { WS_EVENTS, WS_ROOMS } from '../../common/constants/app.constants';
import { RealtimeGateway } from './realtime.gateway';
import {
  KioskNewEvent,
  KioskUpdatedEvent,
  PaymentUpdatedEvent,
  QueueCalledEvent,
  QueueUpdatedEvent,
} from './realtime.types';

/** Spec §3.8: who hears which event. */
const QUEUE_ROOM = WS_ROOMS.perm('APPOINTMENTS_VIEW');
const PAYMENT_ROOM = WS_ROOMS.perm('PAYMENTS_VIEW');

/** Domain-level facade over the gateway — services never touch socket.io directly. */
@Injectable()
export class RealtimeService {
  private readonly logger = new Logger(RealtimeService.name);

  constructor(private readonly gateway: RealtimeGateway) {}

  private emit(rooms: string[], event: string, payload: object): void {
    if (!this.gateway.server) return;
    this.gateway.server.to(rooms).emit(event, payload);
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

  queueUpdated(event: QueueUpdatedEvent): void {
    const rooms = [WS_ROOMS.BOARD, QUEUE_ROOM];
    if (event.doctorId) rooms.push(WS_ROOMS.doctor(event.doctorId));
    this.emit(rooms, WS_EVENTS.QUEUE_UPDATED, event);
  }

  queueCalled(event: QueueCalledEvent): void {
    const rooms = [WS_ROOMS.BOARD, QUEUE_ROOM];
    if (event.doctorId) rooms.push(WS_ROOMS.doctor(event.doctorId));
    this.emit(rooms, WS_EVENTS.QUEUE_CALLED, event);
  }

  kioskNew(event: KioskNewEvent): void {
    this.emit([QUEUE_ROOM], WS_EVENTS.KIOSK_NEW, event);
  }

  kioskUpdated(event: KioskUpdatedEvent): void {
    this.emit([QUEUE_ROOM], WS_EVENTS.KIOSK_UPDATED, event);
  }

  paymentUpdated(event: PaymentUpdatedEvent): void {
    this.emit([PAYMENT_ROOM], WS_EVENTS.PAYMENT_UPDATED, event);
  }
}
