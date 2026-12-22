/**
 * .xlsx / .docx are zip archives, and a zip can lie: the sizes it declares are not checked by SheetJS / mammoth, whose
 * inflaters then grow without bound. So the archive is never handed over as uploaded: its central directory is read
 * with a strict, bounds-checked reader, every entry is really inflated by zlib under a shared output budget, and a new
 * archive (stored entries, correct sizes and CRCs) is built from the verified entries. Whatever this reader cannot
 * see does not exist for the parsers.
 */
import { crc32 as zlibCrc32, inflateRawSync } from 'zlib';
import { TableParseError, tooComplex, UNREADABLE } from './table-limits';

export const ZIP_LIMITS = {
  MAX_ENTRIES: 500,
  /** Total of the REAL uncompressed bytes of all entries. */
  MAX_UNCOMPRESSED_BYTES: 40 * 1024 * 1024,
  MAX_NAME_BYTES: 512,
} as const;

export interface ZipEntry {
  name: string;
  data: Buffer;
}

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;
const EOCD_SIZE = 22;
const CENTRAL_HEADER_SIZE = 46;
const LOCAL_HEADER_SIZE = 30;
const MAX_16 = 0xffff;
const MAX_32 = 0xffffffff;
const METHOD_STORED = 0;
const METHOD_DEFLATE = 8;
const FLAG_ENCRYPTED = 0x1;
const FLAG_UTF8 = 0x800;

const unreadable = (): TableParseError => new TableParseError(UNREADABLE);

const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

/** CRC-32 of the zip format (zlib's when this Node has it). */
export const crc32 = (data: Buffer): number => {
  if (typeof zlibCrc32 === 'function') return zlibCrc32(data) >>> 0;
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = crcTable[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

/** The end record whose comment length closes the file exactly (other trailing bytes are refused). */
const findEndRecord = (zip: Buffer): number => {
  for (let p = zip.length - EOCD_SIZE; p >= Math.max(0, zip.length - EOCD_SIZE - MAX_16); p--) {
    if (zip.readUInt32LE(p) === EOCD_SIGNATURE && p + EOCD_SIZE + zip.readUInt16LE(p + 20) === zip.length) return p;
  }
  throw unreadable();
};

interface CentralEntry {
  name: string;
  method: number;
  crc: number;
  size: number;
  /** [start, end) of the local header + data in the file */
  start: number;
  dataStart: number;
  end: number;
}

/**
 * Reads every entry of a zip. First the whole central directory is checked without inflating anything: an end record
 * that closes the file (its comment included; no trailing bytes), no zip64, single disk, entries ≤ 500, stored or
 * deflate only, no encryption, unique names, every local header where the directory says, and the entries' data
 * ranges disjoint (no two entries share bytes — a classic bomb trick). Then each entry is inflated with
 * `maxOutputLength` = what is left of the 40 MB budget (exceeded → FILE_TOO_COMPLEX at once); every entry must have its
 * declared size and CRC (else unreadable).
 */
export const readZipEntries = (zip: Buffer): ZipEntry[] => {
  if (zip.length < EOCD_SIZE) throw unreadable();
  const eocd = findEndRecord(zip);
  const disk = zip.readUInt16LE(eocd + 4);
  const cdDisk = zip.readUInt16LE(eocd + 6);
  const entriesOnDisk = zip.readUInt16LE(eocd + 8);
  const entries = zip.readUInt16LE(eocd + 10);
  const cdSize = zip.readUInt32LE(eocd + 12);
  const cdOffset = zip.readUInt32LE(eocd + 16);
  if (entries === MAX_16 || cdSize === MAX_32 || cdOffset === MAX_32) throw tooComplex('zip64');
  if (disk !== 0 || cdDisk !== 0 || entriesOnDisk !== entries) throw unreadable();
  if (entries > ZIP_LIMITS.MAX_ENTRIES) throw tooComplex(`${entries} ta ichki fayl`);
  if (cdOffset + cdSize !== eocd) throw unreadable();

  const central: CentralEntry[] = [];
  const names = new Set<string>();
  let p = cdOffset;
  for (let i = 0; i < entries; i++) {
    if (p + CENTRAL_HEADER_SIZE > eocd || zip.readUInt32LE(p) !== CENTRAL_SIGNATURE) throw unreadable();
    const flags = zip.readUInt16LE(p + 8);
    const method = zip.readUInt16LE(p + 10);
    const crc = zip.readUInt32LE(p + 16);
    const compressedSize = zip.readUInt32LE(p + 20);
    const size = zip.readUInt32LE(p + 24);
    const nameLength = zip.readUInt16LE(p + 28);
    const extraLength = zip.readUInt16LE(p + 30);
    const commentLength = zip.readUInt16LE(p + 32);
    const startDisk = zip.readUInt16LE(p + 34);
    const localOffset = zip.readUInt32LE(p + 42);
    const next = p + CENTRAL_HEADER_SIZE + nameLength + extraLength + commentLength;
    if (next > eocd) throw unreadable();
    if (compressedSize === MAX_32 || size === MAX_32 || localOffset === MAX_32) throw tooComplex('zip64');
    if (flags & FLAG_ENCRYPTED || startDisk !== 0 || nameLength === 0 || nameLength > ZIP_LIMITS.MAX_NAME_BYTES) throw unreadable();
    if (method !== METHOD_STORED && method !== METHOD_DEFLATE) throw unreadable();
    const name = zip.subarray(p + CENTRAL_HEADER_SIZE, p + CENTRAL_HEADER_SIZE + nameLength).toString(flags & FLAG_UTF8 ? 'utf8' : 'latin1');
    if (names.has(name)) throw unreadable();
    names.add(name);
    // the entry's local header and data must lie before the central directory
    if (localOffset + LOCAL_HEADER_SIZE > cdOffset || zip.readUInt32LE(localOffset) !== LOCAL_SIGNATURE) throw unreadable();
    const dataStart = localOffset + LOCAL_HEADER_SIZE + zip.readUInt16LE(localOffset + 26) + zip.readUInt16LE(localOffset + 28);
    const end = dataStart + compressedSize;
    if (end > cdOffset) throw unreadable();
    if (method === METHOD_STORED && compressedSize !== size) throw unreadable();
    central.push({ name, method, crc, size, start: localOffset, dataStart, end });
    p = next;
  }
  if (p !== eocd) throw unreadable();
  const byStart = [...central].sort((a, b) => a.start - b.start);
  for (let i = 1; i < byStart.length; i++) if (byStart[i].start < byStart[i - 1].end) throw tooComplex('ustma-ust ichki fayllar');

  const out: ZipEntry[] = [];
  let budget = ZIP_LIMITS.MAX_UNCOMPRESSED_BYTES;
  let inconsistent = false;
  const overBudget = (): TableParseError => tooComplex(`ochilgan hajmi ${ZIP_LIMITS.MAX_UNCOMPRESSED_BYTES / 1024 / 1024} MB dan katta`);
  for (const entry of central) {
    const raw = zip.subarray(entry.dataStart, entry.end);
    let data: Buffer;
    if (entry.method === METHOD_STORED) {
      if (raw.length > budget) throw overBudget();
      data = Buffer.from(raw);
    } else {
      try {
        data = inflateRawSync(raw, { maxOutputLength: Math.max(1, budget) });
      } catch (error) {
        const code = (error as { code?: string }).code;
        if (code === 'ERR_BUFFER_TOO_LARGE' || error instanceof RangeError) throw overBudget();
        throw unreadable();
      }
      if (data.length > budget) throw overBudget();
    }
    // size / CRC mismatches are reported after the walk, so an over-budget archive is always "too complex"
    if (data.length !== entry.size || crc32(data) !== entry.crc) inconsistent = true;
    budget -= data.length;
    out.push({ name: entry.name, data });
  }
  if (inconsistent) throw unreadable();
  return out;
};

const u16 = (v: number): Buffer => {
  const b = Buffer.alloc(2);
  b.writeUInt16LE(v);
  return b;
};
const u32 = (v: number): Buffer => {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(v >>> 0);
  return b;
};

/** A plain zip of stored entries with correct sizes and CRCs (UTF-8 names). */
export const buildZip = (entries: ZipEntry[]): Buffer => {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const nameBytes = Buffer.from(name, 'utf8');
    const crc = crc32(data);
    const common = [u16(20), u16(FLAG_UTF8), u16(METHOD_STORED), u16(0), u16(0x21), u32(crc), u32(data.length), u32(data.length), u16(nameBytes.length), u16(0)];
    const local = Buffer.concat([u32(LOCAL_SIGNATURE), ...common, nameBytes, data]);
    centrals.push(Buffer.concat([u32(CENTRAL_SIGNATURE), u16(20), ...common, u16(0), u16(0), u16(0), u32(0), u32(offset), nameBytes]));
    locals.push(local);
    offset += local.length;
  }
  const central = Buffer.concat(centrals);
  const end = Buffer.concat([u32(EOCD_SIGNATURE), u16(0), u16(0), u16(entries.length), u16(entries.length), u32(central.length), u32(offset), u16(0)]);
  return Buffer.concat([...locals, central, end]);
};

/** The uploaded archive rebuilt from its verified entries — the only thing the parsers ever see. */
export const normalizeZip = (zip: Buffer): Buffer => buildZip(readZipEntries(zip));
