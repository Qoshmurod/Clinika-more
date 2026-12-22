import { BadRequestException, CallHandler, ExecutionContext, ServiceUnavailableException } from '@nestjs/common';
import { EventEmitter } from 'events';
import { lastValueFrom, of } from 'rxjs';
import { PassThrough } from 'stream';
import { contentDisposition } from './file-response.util';
import { assertFileType, MAX_UPLOAD_BYTES, mimeOf, UPLOAD_LIMITS, uploadedName, uploadInterceptor } from './upload';

const file = (originalname: string, mimetype: string, buffer: Buffer): Express.Multer.File =>
  ({ originalname, mimetype, buffer, size: buffer.length, fieldname: 'file' }) as Express.Multer.File;

const PDF = Buffer.from('%PDF-1.7\n%âãÏÓ\n');
const ZIP = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);

describe('assertFileType', () => {
  it('15 MB limit', () => {
    expect(MAX_UPLOAD_BYTES).toBe(15 * 1024 * 1024);
  });

  it('accepts a matching extension, MIME and content; returns the kind', () => {
    expect(assertFileType(file('Shartnoma №1.PDF', 'application/pdf', PDF), ['pdf', 'docx'])).toBe('pdf');
    expect(assertFileType(file('list.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ZIP), ['xlsx', 'csv'])).toBe('xlsx');
    expect(assertFileType(file('a.csv', 'text/csv', Buffer.from('F.I.O;Tel\n')), ['csv'])).toBe('csv');
  });

  it('a generic octet-stream MIME is accepted when the content matches', () => {
    expect(assertFileType(file('scan.png', 'application/octet-stream', PNG), ['png'])).toBe('png');
  });

  it('rejects an extension outside the list (.exe)', () => {
    expect(() => assertFileType(file('setup.exe', 'application/x-msdownload', Buffer.from('MZ')), ['pdf', 'png'])).toThrow(BadRequestException);
    expect(() => assertFileType(file('noext', 'application/pdf', PDF), ['pdf'])).toThrow(BadRequestException);
  });

  it('rejects a MIME that does not belong to the extension', () => {
    expect(() => assertFileType(file('a.pdf', 'text/html', PDF), ['pdf'])).toThrow(BadRequestException);
  });

  it('rejects content that does not match the extension', () => {
    expect(() => assertFileType(file('a.pdf', 'application/pdf', Buffer.from('<html>')), ['pdf'])).toThrow(BadRequestException);
    expect(() => assertFileType(file('a.docx', 'application/octet-stream', PDF), ['docx'])).toThrow(BadRequestException);
    expect(() => assertFileType(file('a.csv', 'text/csv', Buffer.from([0x4d, 0x5a, 0x00, 0x00])), ['csv'])).toThrow(BadRequestException);
  });

  it('rejects an empty file', () => {
    expect(() => assertFileType(file('a.pdf', 'application/pdf', Buffer.alloc(0)), ['pdf'])).toThrow(BadRequestException);
  });
});

describe('uploadedName / mimeOf', () => {
  it('keeps unicode, drops path parts and control characters, max 200 chars', () => {
    expect(uploadedName(file('C:\\docs\\Ro‘yxat\u0000.xlsx', '', ZIP))).toBe('Ro‘yxat.xlsx');
    const long = uploadedName(file(`${'a'.repeat(300)}.pdf`, '', PDF));
    expect(long.length).toBe(200);
    expect(long.endsWith('.pdf')).toBe(true);
  });

  it('drops bidi control characters (U+202A–202E, U+2066–2069) so a name cannot hide its real extension', () => {
    expect(uploadedName(file('invoice\u202Efdp.exe', '', PDF))).toBe('invoicefdp.exe');
    expect(uploadedName(file('\u202ARo\u202B‘y\u202Cx\u202Dat\u2066.\u2067x\u2068ls\u2069x', '', ZIP))).toBe('Ro‘yxat.xlsx');
    expect(uploadedName(file('\u202E', '', PDF))).toBe('file');
  });

  it('canonical MIME per kind', () => {
    expect(mimeOf('docx')).toBe('application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    expect(mimeOf('jpg')).toBe('image/jpeg');
  });
});

describe('contentDisposition', () => {
  it('attachment with an ASCII fallback and an RFC 5987 UTF-8 name', () => {
    expect(contentDisposition('Shartnoma "№1" (o‘zbek).pdf')).toBe(
      `attachment; filename="Shartnoma __1_ (o_zbek).pdf"; filename*=UTF-8''Shartnoma%20%22%E2%84%961%22%20%28o%E2%80%98zbek%29.pdf`,
    );
  });
});

describe('uploadInterceptor', () => {
  const BOUNDARY = 'smokeBoundary';
  /** A multipart request whose body arrives only when `finish` is called (a slow upload). */
  const slowUpload = () => {
    const req = Object.assign(new PassThrough(), {
      headers: { 'content-type': `multipart/form-data; boundary=${BOUNDARY}`, 'transfer-encoding': 'chunked' },
    }) as PassThrough & { headers: Record<string, string>; files?: Record<string, Express.Multer.File[]> };
    const res = new EventEmitter();
    const context = { switchToHttp: () => ({ getRequest: () => req, getResponse: () => res }) } as unknown as ExecutionContext;
    const finish = (): void => {
      req.end(`--${BOUNDARY}\r\nContent-Disposition: form-data; name="file"; filename="a.csv"\r\nContent-Type: text/csv\r\n\r\nF.I.O\r\n--${BOUNDARY}--\r\n`);
    };
    return { req, res, context, finish };
  };
  const next: CallHandler = { handle: () => of('handled') };

  it('at most 2 uploads are received at once: the 3rd gets 503 PARSER_BUSY before its body is read; a finished response frees the slot', async () => {
    expect(UPLOAD_LIMITS.CONCURRENT).toBe(2);
    const Interceptor = uploadInterceptor([{ name: 'file', maxCount: 1 }]);
    const interceptor = new Interceptor();
    const [a, b] = [slowUpload(), slowUpload()];
    const pendingA = interceptor.intercept(a.context, next);
    const pendingB = interceptor.intercept(b.context, next);

    const c = slowUpload();
    const refused = await Promise.resolve(interceptor.intercept(c.context, next)).catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(ServiceUnavailableException);
    expect((refused as ServiceUnavailableException).getResponse()).toMatchObject({ code: 'PARSER_BUSY' });
    expect(c.req.readableFlowing).toBeNull(); // nothing of its body was read

    a.finish();
    expect(await lastValueFrom(await pendingA)).toBe('handled');
    expect(a.req.files?.file?.[0].buffer.toString()).toBe('F.I.O');
    // still busy until A's response is sent
    const d = slowUpload();
    await expect(Promise.resolve(interceptor.intercept(d.context, next))).rejects.toBeInstanceOf(ServiceUnavailableException);
    a.res.emit('finish');
    a.res.emit('close'); // both events: counted once
    const e = slowUpload();
    const pendingE = interceptor.intercept(e.context, next);
    e.finish();
    expect(await lastValueFrom(await pendingE)).toBe('handled');

    b.finish();
    await pendingB;
    b.res.emit('close'); // an aborted connection frees the slot too
    e.res.emit('finish');
    const f = slowUpload();
    const g = slowUpload();
    const pendingF = interceptor.intercept(f.context, next);
    const pendingG = interceptor.intercept(g.context, next);
    f.finish();
    g.finish();
    await Promise.all([pendingF, pendingG]);
    f.res.emit('finish');
    g.res.emit('finish');
  });
});
