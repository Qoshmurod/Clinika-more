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
import { runAsSystem } from '../../common/branch-scope/branch-scope';
import { WS_NAMESPACE, WS_ROOMS } from '../../common/constants/app.constants';
import { UserStatus } from '../../common/constants/enums';
import { PERMISSION_CODES } from '../../common/permissions/permissions.catalog';
import { TelegramNotifier } from '../../common/notifications/telegram-notifier';
import { JwtAccessPayload } from '../../common/types/auth.types';
import { BranchDirectory } from '../branches/branch-directory.service';
import { resolveUserAccess, USER_ACCESS_RELATIONS } from '../permissions/user-access';
import { issuedBefore, loadTwoFactorState } from '../two-factor/two-factor-state';
import { User } from '../users/entities/user.entity';
import { roomsFor } from './realtime-rooms';

/**
 * Socket.IO gateway. Anonymous sockets only join the public `board:<branch>` room (queue screen; `auth.branch` is the branch code);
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
    private readonly branches: BranchDirectory,
    private readonly telegram: TelegramNotifier,
  ) {}

  afterInit(): void {
    this.logger.log(`Realtime gateway ready on namespace ${WS_NAMESPACE}`);
  }

  /** Sockets have no request scope; the account itself tells the branch (see `roomsFor`). */
  handleConnection(client: Socket): Promise<void> {
    return runAsSystem(() => this.connect(client));
  }

  private async connect(client: Socket): Promise<void> {
    const code = (client.handshake.auth as { branch?: unknown } | undefined)?.branch;
    const board = await this.branches.forBoard(typeof code === 'string' ? code : undefined);
    if (board) await client.join(WS_ROOMS.board(board.id));
    const token = this.extractToken(client);
    if (!token) return;
    try {
      const payload = await this.jwt.verifyAsync<JwtAccessPayload>(token);
      const user = await this.users.findOne({ where: { id: payload.sub }, relations: { doctor: true, ...USER_ACCESS_RELATIONS } });
      if (!user || user.status !== UserStatus.ACTIVE) return;
      const twoFactor = await loadTwoFactorState(this.users.manager, user, this.telegram.twoFactorEnabled);
      if (issuedBefore(payload, twoFactor.sessionsEndedAt)) return;
      await client.join(await this.roomsOf(user, twoFactor.setupRequired));
      client.data.userId = user.id;
    } catch {
      // Invalid/expired token → socket stays anonymous (board only).
      client.emit('auth:error', { message: 'Invalid or expired token' });
    }
  }

  /** Brings the open sockets of a user (on every replica) in line with the account's current state. */
  syncUser(userId: string): Promise<void> {
    return runAsSystem(() => this.sync(userId));
  }

  private async sync(userId: string): Promise<void> {
    if (!this.server) return;
    const user = await this.users.findOne({ where: { id: userId }, relations: { doctor: true, ...USER_ACCESS_RELATIONS } });
    if (!user || user.status !== UserStatus.ACTIVE) return this.disconnectUser(userId);
    const twoFactor = await loadTwoFactorState(this.users.manager, user, this.telegram.twoFactorEnabled);
    const allowed = await this.roomsOf(user, twoFactor.setupRequired);
    // The account may have moved between branches: leave the rooms of all of them
    const branchIds = [null, ...(await this.branches.all()).map((b) => b.id)];
    const stale = branchIds.flatMap((id) => PERMISSION_CODES.map((code) => WS_ROOMS.perm(code, id)));
    if (user.doctor) stale.push(WS_ROOMS.doctor(user.doctor.id));
    const sockets = this.server.in(WS_ROOMS.user(userId));
    sockets.socketsLeave(stale.filter((room) => !allowed.includes(room)));
    sockets.socketsJoin(allowed);
  }

  /** Until a mandatory authenticator app is connected, a socket hears nothing but its own user room. */
  private async roomsOf(user: User, setupRequired: boolean): Promise<string[]> {
    if (setupRequired) return [WS_ROOMS.user(user.id)];
    return roomsFor(user, (await resolveUserAccess(this.users.manager, user)).permissions);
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
