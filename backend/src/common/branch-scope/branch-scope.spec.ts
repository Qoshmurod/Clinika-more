import { DataSource } from 'typeorm';
import { installBranchScope } from './branch-scope.driver';
import { currentScope, requestScope, runAsSystem, runInBranch, setRequestScope } from './branch-scope';

/** A pool of one connection that records what is sent to it. */
const fakeSource = () => {
  const sent: unknown[][] = [];
  const client = { query: async (_sql: string, params: unknown[]) => void sent.push(params) };
  const released: unknown[] = [];
  const obtain = async () => [client, (e?: unknown) => released.push(e)];
  const driver = { obtainMasterConnection: obtain, obtainSlaveConnection: obtain };
  installBranchScope({ driver } as unknown as DataSource);
  return { sent, driver, client, released };
};

describe('branch scope', () => {
  it('is empty outside requests and after leaving a scope', () => {
    expect(currentScope().mode).toBe('none');
    runAsSystem(() => expect(currentScope().mode).toBe('all'));
    expect(currentScope().mode).toBe('none');
  });

  it('keeps parallel requests apart', async () => {
    const request = (branchId: string) =>
      new Promise<string | null>((resolve) =>
        requestScope(null, null, () => {
          setRequestScope({ mode: 'branch', branchId, headOffice: false });
          setTimeout(() => resolve(currentScope().branchId), 5);
        }),
      );
    expect(await Promise.all([request('a'), request('b')])).toEqual(['a', 'b']);
  });

  it('writes the scope to a connection before it is used, and again only when it changes', async () => {
    const { sent, driver } = fakeSource();
    await runInBranch('a', () => driver.obtainMasterConnection());
    await runInBranch('a', () => driver.obtainMasterConnection());
    await driver.obtainMasterConnection();
    expect(sent).toEqual([['clinika_app'], ['branch', 'a', '1'], ['', '', '']]);
  });

  it('drops a connection whose scope could not be set', async () => {
    const { driver, client, released } = fakeSource();
    client.query = async () => {
      throw new Error('lost');
    };
    await expect(runAsSystem(() => driver.obtainMasterConnection())).rejects.toThrow('lost');
    expect(released).toHaveLength(1);
    expect(released[0]).toBeInstanceOf(Error);
  });
});
