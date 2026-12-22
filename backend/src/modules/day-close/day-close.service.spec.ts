import { DayCloseService } from './day-close.service';

describe('DayCloseService.loadDay', () => {
  const row = { paymentId: 'p1' };
  const build = () => {
    const svc = Object.create(DayCloseService.prototype) as DayCloseService & Record<string, jest.Mock>;
    svc['readDay'] = jest.fn().mockResolvedValue({ payments: [row], txIds: new Map() });
    return svc;
  };
  const managerWith = (snapshot: unknown) => {
    const qb = { select: jest.fn().mockReturnThis(), addSelect: jest.fn().mockReturnThis(), where: jest.fn().mockReturnThis(), getOne: jest.fn().mockResolvedValue(snapshot) };
    return { getRepository: () => ({ createQueryBuilder: () => qb }) } as never;
  };

  it('returns the open-day view when the closure was reopened meanwhile (no throw)', async () => {
    const res = await build().loadDay(managerWith(null), '2026-10-01', 'Asia/Tashkent', 'c1');
    expect(res.reopened).toBe(true);
    expect(res.payments).toEqual([{ ...row, closedAfter: false }]);
  });

  it('flags payments missing from the snapshot', async () => {
    const res = await build().loadDay(managerWith({ snapshotPaymentIds: [], snapshotTxIds: [] }), '2026-10-01', 'Asia/Tashkent', 'c1');
    expect(res.reopened).toBe(false);
    expect(res.payments[0]).toMatchObject({ closedAfter: true });
  });
});
