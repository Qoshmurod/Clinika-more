import { Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import {
  OnGatewayConnection,
  OnGatewayInit,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { Repository } from 'typeorm';
import { WS_NAMESPACE, WS_ROOMS } from '../../common/constants/app.constants';
import { UserStatus } from '../../common/constants/enums';
import { PERMISSION_CODES } from '../../common/permissions/permissions.catalog';
import { JwtAccessPayload } from '../../common/types/auth.types';
import { resolveUserAccess, USER_ACCESS_RELATIONS } from '../permissions/user-access';
import { User } from '../users/entities/user.entity';
import { roomsFor } from './realtime-rooms';

/**
 * Socket.IO gateway. Anonymous sockets only join the public `board` room (queue screen);
 * authenticated sockets join `perm:<CODE>` rooms of their effective permissions plus user / doctor rooms (`roomsFor`).
 * `syncUser` re-applies them to open sockets when an account, its role or its permissions change.
 * CORS is configured by the adapter in main.ts.
 */
@WebSocketGateway({ namespace: WS_NAMESPACE })
export class RealtimeGateway implements OnGatewayInit, OnGatewayConnection {
  private readonly logger = new Logger(RealtimeGateway.name);

  @WebSocketServer()
  server: Server;

  constructor(
    private readonly jwt: JwtService,
    @InjectRepository(User) private readonly users: Repository<User>,
  ) {}

  afterInit(): void {
    this.logger.log(`Realtime gateway ready on namespace ${WS_NAMESPACE}`);
  }

  async handleConnection(client: Socket): Promise<void> {
    await client.join(WS_ROOMS.BOARD);
    const token = this.extractToken(client);
    if (!token) return;
    try {
      const payload = await this.jwt.verifyAsync<JwtAccessPayload>(token);
      const user = await this.users.findOne({ where: { id: payload.sub }, relations: { doctor: true, ...USER_ACCESS_RELATIONS } });
      if (!user || user.status !== UserStatus.ACTIVE) return;
      const access = await resolveUserAccess(this.users.manager, user);
      await client.join(roomsFor(user, access.permissions));
      client.data.userId = user.id;
    } catch {
      // Invalid/expired token → socket stays anonymous (board only).
      client.emit('auth:error', { message: 'Invalid or expired token' });
    }
  }

  /** Brings the open sockets of a user (on every replica) in line with the account's current state. */
  async syncUser(userId: string): Promise<void> {
    if (!this.server) return;
    const user = await this.users.findOne({ where: { id: userId }, relations: { doctor: true, ...USER_ACCESS_RELATIONS } });
    if (!user || user.status !== UserStatus.ACTIVE) return this.disconnectUser(userId);
    const access = await resolveUserAccess(this.users.manager, user);
    const allowed = roomsFor(user, access.permissions);
    const stale = PERMISSION_CODES.map(WS_ROOMS.perm);
    if (user.doctor) stale.push(WS_ROOMS.doctor(user.doctor.id));
    const sockets = this.server.in(WS_ROOMS.user(userId));
    sockets.socketsLeave(stale.filter((room) => !allowed.includes(room)));
    sockets.socketsJoin(allowed);
  }

  disconnectUser(userId: string): void {
    this.server?.in(WS_ROOMS.user(userId)).disconnectSockets(true);
  }

  private extractToken(client: Socket): string | null {
    const auth = client.handshake.auth as { token?: unknown } | undefined;
    if (auth && typeof auth.token === 'string' && auth.token) return auth.token;
    const header = client.handshake.headers.authorization;
    if (typeof header === 'string' && header.startsWith('Bearer ')) return header.slice(7);
    return null;
  }
}
