import { ConflictException, ServiceUnavailableException } from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
import { AllExceptionsFilter, isExpectedUnavailable } from './all-exceptions.filter';

type Normalized = { status: number; code: string; message: string };
const normalize = (error: unknown): Normalized =>
  (new AllExceptionsFilter() as unknown as { normalize(e: unknown): Normalized }).normalize(error);
const pgError = (code: string, constraint?: string) =>
  new QueryFailedError('SELECT 1', [], Object.assign(new Error('pg error'), { code, constraint }));

describe('AllExceptionsFilter.normalize', () => {
  it('maps a PostgreSQL deadlock to 409 so the client can retry', () => {
    expect(normalize(pgError('40P01'))).toMatchObject({ status: 409, code: 'CONFLICT' });
  });

  it('still maps unique violations to 409', () => {
    expect(normalize(pgError('23505', 'uq_x'))).toMatchObject({ status: 409, code: 'CONFLICT' });
  });

  it('maps invalid text bytes (NUL / bad UTF-8, 22021) and untranslatable characters (22P05) to 400 BAD_REQUEST (M8)', () => {
    for (const code of ['22021', '22P05']) {
      const res = normalize(pgError(code));
      expect(res).toMatchObject({ status: 400, code: 'BAD_REQUEST' });
      expect(res.message).toMatch(/invalid character/i);
    }
  });

  it('keeps a custom error code from an HttpException body', () => {
    expect(normalize(new ConflictException({ code: 'QUANTITY_EXHAUSTED', message: 'no units left' }))).toMatchObject({
      status: 409,
      code: 'QUANTITY_EXHAUSTED',
      message: 'no units left',
    });
  });
});

describe('AllExceptionsFilter logging level', () => {
  it('a coded 503 (PARSER_BUSY) is expected load shedding, a plain 503 / 500 is not', () => {
    const busy = normalize(new ServiceUnavailableException({ code: 'PARSER_BUSY', message: 'busy' }));
    expect(busy).toMatchObject({ status: 503, code: 'PARSER_BUSY' });
    expect(isExpectedUnavailable(busy.status, busy.code)).toBe(true);
    const plain = normalize(new ServiceUnavailableException('down'));
    expect(isExpectedUnavailable(plain.status, plain.code)).toBe(false);
    expect(isExpectedUnavailable(500, 'SOMETHING')).toBe(false);
  });
});
