import { Role, UserStatus } from '../../common/constants/enums';
import { PermissionCode } from '../../common/permissions/permissions.catalog';
import { RealtimeGateway } from './realtime.gateway';

/** In-memory Socket.IO server: rooms of one connected socket, addressed through its user room. */
const fakeServer = (rooms: string[]) => {
  const socket = { rooms: new Set(rooms), connected: true };
  const target = {
    socketsJoin: (r: string[]) => r.forEach((x) => socket.rooms.add(x)),
    socketsLeave: (r: string[]) => r.forEach((x) => socket.rooms.delete(x)),
    disconnectSockets: () => { socket.connected = false; },
  };
  const nobody = { socketsJoin: () => undefined, socketsLeave: () => undefined, disconnectSockets: () => undefined };
  return { socket, server: { in: (room: string) => (socket.rooms.has(room) ? target : nobody) } };
};

const build = (user: object | null, grants: PermissionCode[], rooms: string[], twoFactorRequired = false) => {
  const query = async (text: string) => (text.includes('user_two_factor') ? [{ enabled_at: null, sessions_ended_at: null, required: twoFactorRequired }] : []);
  const manager = { getRepository: () => ({ find: async () => grants.map((permission) => ({ permission, canGrant: false })) }), query };
  const users = { findOne: async () => user, manager };
  const gateway = new RealtimeGateway({} as never, users as never, { all: async () => [{ id: 'b1' }, { id: 'b2' }] } as never, { twoFactorEnabled: false } as never);
  const { socket, server } = fakeServer(rooms);
  gateway.server = server as never;
  return { gateway, socket };
};
const staff = { id: 'u1', role: Role.STAFF, branchId: 'b1', status: UserStatus.ACTIVE, roleId: null, customRole: null, doctor: null };

describe('RealtimeGateway.syncUser', () => {
  it('leaves the rooms of revoked permissions and joins those of new ones', async () => {
    const { gateway, socket } = build(staff, ['APPOINTMENTS_VIEW'], ['board', 'user:u1', 'perm:PAYMENTS_VIEW:b1']);
    await gateway.syncUser('u1');
    expect([...socket.rooms].sort()).toEqual(['board', 'perm:APPOINTMENTS_VIEW:b1', 'user:u1']);
    expect(socket.connected).toBe(true);
  });

  it('an account moved to another branch stops hearing the old one', async () => {
    const { gateway, socket } = build({ ...staff, branchId: 'b2' }, ['PAYMENTS_VIEW'], ['user:u1', 'perm:PAYMENTS_VIEW:b1']);
    await gateway.syncUser('u1');
    expect([...socket.rooms].sort()).toEqual(['perm:PAYMENTS_VIEW:b2', 'user:u1']);
  });

  it('an account that is no longer a doctor leaves its doctor room', async () => {
    const { gateway, socket } = build({ ...staff, doctor: { id: 'd1' } }, [], ['board', 'user:u1', 'doctor:d1']);
    await gateway.syncUser('u1');
    expect([...socket.rooms].sort()).toEqual(['board', 'user:u1']);
  });

  it.each([UserStatus.INACTIVE, UserStatus.BLOCKED])('disconnects an %s account', async (status) => {
    const { gateway, socket } = build({ ...staff, status }, ['PAYMENTS_VIEW'], ['board', 'user:u1', 'perm:PAYMENTS_VIEW:b1']);
    await gateway.syncUser('u1');
    expect(socket.connected).toBe(false);
  });

  it('disconnects a deleted account', async () => {
    const { gateway, socket } = build(null, [], ['board', 'user:u1']);
    await gateway.syncUser('u1');
    expect(socket.connected).toBe(false);
  });

  it('hears nothing until a mandatory authenticator app is connected', async () => {
    const { gateway, socket } = build(staff, ['PAYMENTS_VIEW'], ['board', 'user:u1', 'perm:PAYMENTS_VIEW:b1'], true);
    await gateway.syncUser('u1');
    expect([...socket.rooms].sort()).toEqual(['board', 'user:u1']);
    expect(socket.connected).toBe(true);
  });
});
