import { mkdtempSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { AppConfig } from '../config/configuration';
import { buildSslOptions } from './typeorm.options';

const db = (over: Partial<AppConfig['database']>): AppConfig['database'] => ({
  host: 'db', port: 5432, name: 'x', user: 'x', password: 'x', ssl: true, sslCa: '', sslRejectUnauthorized: true, logging: false, ...over,
});

describe('buildSslOptions', () => {
  it('is off when DATABASE_SSL is false', () => {
    expect(buildSslOptions(db({ ssl: false }))).toBe(false);
  });

  it('verifies the server certificate by default', () => {
    expect(buildSslOptions(db({}))).toEqual({ rejectUnauthorized: true });
  });

  it('turns verification off only by explicit opt-out', () => {
    expect(buildSslOptions(db({ sslRejectUnauthorized: false }))).toEqual({ rejectUnauthorized: false });
  });

  it('loads a private CA from a file', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'ca-')), 'ca.pem');
    writeFileSync(file, '-----BEGIN CERTIFICATE-----\nTEST\n-----END CERTIFICATE-----\n');
    expect(buildSslOptions(db({ sslCa: file }))).toEqual({ rejectUnauthorized: true, ca: expect.stringContaining('TEST') });
  });
});
