import { Role } from '../../common/constants/enums';
import { issuedBefore, loadTwoFactorState } from './two-factor-state';

const state = (role: Role, row: { enabled_at: Date | null; required: boolean }, telegram = false) =>
  loadTwoFactorState({ query: async () => [{ sessions_ended_at: null, ...row }] } as never, { id: 'u1', role, roleId: null }, telegram);

describe('loadTwoFactorState', () => {
  it('asks for the set-up only when mandatory and not connected', async () => {
    expect((await state(Role.STAFF, { enabled_at: null, required: true })).setupRequired).toBe(true);
    expect((await state(Role.STAFF, { enabled_at: null, required: false })).setupRequired).toBe(false);
    expect((await state(Role.STAFF, { enabled_at: new Date(), required: true })).setupRequired).toBe(false);
  });

  it('never asks the kiosk, even with leftovers of an earlier account type', async () => {
    expect(await state(Role.KIOSK, { enabled_at: new Date(), required: true })).toMatchObject({ enabled: false, required: false, setupRequired: false });
  });

  it('takes the Telegram code for the second step of the super admin only', async () => {
    expect((await state(Role.SUPER_ADMIN, { enabled_at: null, required: true }, true)).setupRequired).toBe(false);
    expect((await state(Role.SUPER_ADMIN, { enabled_at: null, required: true })).setupRequired).toBe(true);
    expect((await state(Role.DOCTOR, { enabled_at: null, required: true }, true)).setupRequired).toBe(true);
  });
});

describe('issuedBefore', () => {
  const ended = new Date(1_800_000_000_500);
  it('compares milliseconds, and whole seconds for old tokens', () => {
    expect(issuedBefore({ issuedAt: 1_800_000_000_499, iat: 1_800_000_000 }, ended)).toBe(true);
    expect(issuedBefore({ issuedAt: 1_800_000_000_500, iat: 1_800_000_000 }, ended)).toBe(false);
    expect(issuedBefore({ iat: 1_800_000_000 }, ended)).toBe(true);
    expect(issuedBefore({ iat: 1_800_000_001 }, ended)).toBe(false);
    expect(issuedBefore({}, ended)).toBe(true);
    expect(issuedBefore({ iat: 1 }, null)).toBe(false);
  });
});
