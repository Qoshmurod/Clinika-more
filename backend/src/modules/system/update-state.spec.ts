import { ConfigService } from '@nestjs/config';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseEnvFile, UpdateStateService } from './update-state.service';

describe('UpdateStateService', () => {
  let dir: string;
  const make = (d: string, requestDir = d) =>
    new UpdateStateService({ getOrThrow: () => ({ updateStateDir: d, updateRequestDir: requestDir }) } as unknown as ConfigService);

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'update-state-'));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('missing dir → supported=false', async () => {
    const state = await make(join(dir, 'nope')).read();
    expect(state.supported).toBe(false);
    expect(state.available).toBe(false);
    expect(state.commits).toEqual([]);
    expect(state.updateTime).toBe('22:00');
  });

  it('status.env available=1 and commits.txt parsed', async () => {
    await writeFile(
      join(dir, 'status.env'),
      'current=abc1234\nremote=def5678\navailable=1\ncount=2\ncheckedAt=2026-10-25T10:00:00+05:00\nupdateTime=23:30\n',
    );
    await writeFile(join(dir, 'commits.txt'), 'def5678 feat: a = b\n1111111 fix: x\n');
    const state = await make(dir).read();
    expect(state).toMatchObject({ supported: true, available: true, current: 'abc1234', remote: 'def5678', count: 2, updateTime: '23:30', lastFailed: false });
    expect(state.commits).toEqual([
      { hash: 'def5678', subject: 'feat: a = b' },
      { hash: '1111111', subject: 'fix: x' },
    ]);
  });

  it('last.env ending with "xato" → lastFailed', async () => {
    await writeFile(join(dir, 'last.env'), 'lastUpdate=2026-10-25T22:00:00+05:00 abc->def xato (build)\n');
    expect((await make(dir).read()).lastFailed).toBe(true);
    await writeFile(join(dir, 'last.env'), 'lastUpdate=2026-10-25T22:00:00+05:00 abc->def ok\n');
    expect((await make(dir).read()).lastFailed).toBe(false);
  });

  it('request() writes request file', async () => {
    const requestDir = await mkdtemp(join(tmpdir(), 'update-request-'));
    const service = make(dir, requestDir);
    await service.request('admin01');
    expect(await readFile(join(requestDir, 'request'), 'utf8')).toMatch(/^\d{4}-.*Z admin01\n$/);
    expect((await service.read()).requested).toMatch(/admin01$/);
    await rm(requestDir, { recursive: true, force: true });
  });

  it('parseEnvFile keeps = in values and skips junk', () => {
    expect(parseEnvFile('a=1\n\n=x\nnoeq\nb=c=d\n')).toEqual({ a: '1', b: 'c=d' });
  });
});
