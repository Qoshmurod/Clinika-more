import { ConflictException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Role } from '../../common/constants/enums';
import { AuthUser } from '../../common/types/auth.types';
import { AuditService } from '../audit/audit.service';
import { SystemController } from './system.controller';
import { UpdateState, UpdateStateService } from './update-state.service';

const admin = { id: 'sa', login: 'admin01', role: Role.SUPER_ADMIN, isSuperAdmin: true } as AuthUser;
const meta = { ip: '127.0.0.1', userAgent: 'jest' };
const pending: UpdateState = {
  supported: true, available: true, current: 'abc', remote: 'def', count: 2, checkedAt: 'x', updateTime: '22:00',
  commits: [], requested: null, lastUpdate: null, lastFailed: false,
};

/** A DataSource whose transaction runs the callback and records whether it committed or rolled back. */
const fakeDataSource = () => {
  const manager = { tx: true };
  const outcome: { committed?: boolean } = {};
  const dataSource = {
    transaction: async (cb: (m: unknown) => Promise<unknown>) => {
      try {
        const result = await cb(manager);
        outcome.committed = true;
        return result;
      } catch (error) {
        outcome.committed = false;
        throw error;
      }
    },
  } as unknown as DataSource;
  return { dataSource, manager, outcome };
};

describe('SystemController.requestUpdate (M7)', () => {
  const build = (requestFails: boolean) => {
    const { dataSource, manager, outcome } = fakeDataSource();
    const audit = { log: jest.fn().mockResolvedValue(undefined) };
    const state = {
      read: jest.fn().mockResolvedValue(pending),
      request: requestFails ? jest.fn().mockRejectedValue(new Error('EACCES')) : jest.fn().mockResolvedValue(undefined),
    };
    const controller = new SystemController(state as unknown as UpdateStateService, audit as unknown as AuditService, dataSource);
    return { controller, audit, state, manager, outcome };
  };

  it('writes the audit row in the same transaction as the request file', async () => {
    const { controller, audit, state, manager, outcome } = build(false);
    await controller.requestUpdate(admin, meta);
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'SYSTEM_UPDATE', userId: 'sa' }), manager);
    expect(state.request).toHaveBeenCalledWith('admin01');
    expect(outcome.committed).toBe(true);
  });

  it('a failed request-file write rolls the audit row back and answers 409 UPDATE_STATE_UNWRITABLE', async () => {
    const { controller, audit, outcome } = build(true);
    const error = await controller.requestUpdate(admin, meta).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ConflictException);
    expect((error as ConflictException).getResponse()).toMatchObject({ code: 'UPDATE_STATE_UNWRITABLE' });
    expect(audit.log).toHaveBeenCalledWith(expect.anything(), expect.anything()); // written inside the transaction …
    expect(outcome.committed).toBe(false); // … which rolled back
  });
});
