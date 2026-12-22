import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { AppConfig } from '../../config/configuration';

export interface UpdateState {
  /** False when the host update agent has never written a status (not installed or dev machine). */
  supported: boolean;
  available: boolean;
  current: string | null;
  remote: string | null;
  count: number;
  checkedAt: string | null;
  updateTime: string;
  commits: { hash: string; subject: string }[];
  /** Content of the `request` file while a "update now" request waits for the agent. */
  requested: string | null;
  lastUpdate: string | null;
  lastFailed: boolean;
}

/** Parses `KEY=value` lines (the agent's `status.env` / `last.env`); values may contain `=`. */
export const parseEnvFile = (text: string): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const line of text.split('\n')) {
    const index = line.indexOf('=');
    if (index <= 0) continue;
    out[line.slice(0, index).trim()] = line.slice(index + 1).trim().replace(/^"(.*)"$/, '$1');
  }
  return out;
};

/**
 * Reads the root-owned state folder published by `deploy/auto-update.sh` (mounted read-only) and writes the
 * "update now" `request` file into the separate, container-writable request folder.
 */
@Injectable()
export class UpdateStateService {
  private readonly dir: string;
  private readonly requestDir: string;

  constructor(config: ConfigService) {
    const app = config.getOrThrow<AppConfig>('app');
    this.dir = app.updateStateDir;
    this.requestDir = app.updateRequestDir;
  }

  private async readText(name: string, dir = this.dir): Promise<string> {
    try {
      return await readFile(join(dir, name), 'utf8');
    } catch {
      return '';
    }
  }

  async read(): Promise<UpdateState> {
    const status = parseEnvFile(await this.readText('status.env'));
    const last = parseEnvFile(await this.readText('last.env'));
    const request = (await this.readText('request', this.requestDir)).trim();
    const lastUpdate = last.lastUpdate || null;
    return {
      supported: Boolean(status.checkedAt),
      available: status.available === '1',
      current: status.current || null,
      remote: status.remote || null,
      count: Number(status.count || 0),
      checkedAt: status.checkedAt || null,
      updateTime: status.updateTime || '22:00',
      commits: (await this.readText('commits.txt'))
        .split('\n')
        .filter((line) => line.trim())
        .map((line) => {
          const space = line.indexOf(' ');
          return space < 0 ? { hash: line, subject: '' } : { hash: line.slice(0, space), subject: line.slice(space + 1) };
        }),
      requested: request || null,
      lastUpdate,
      lastFailed: lastUpdate !== null && /\bxato\b/.test(lastUpdate),
    };
  }

  /** Asks the agent to apply the pending update on its next run (within a minute). */
  async request(login: string): Promise<void> {
    await writeFile(join(this.requestDir, 'request'), `${new Date().toISOString()} ${login}\n`);
  }
}
