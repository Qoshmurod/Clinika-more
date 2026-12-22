/**
 * Reads consumption norms out of the labs' signed Excel workbooks (pure: no I/O, for tests).
 *
 * Two layouts are recognised:
 * - "standard" (`материал сарфи меъёри`, `ПЦР гепатит`, …): a header row with «Перечень», «Ед. измер.», «Количество»;
 *   an analysis starts on a row with its number and name, its materials follow (name, unit, amount per analysis) until
 *   «Итого».
 * - "medium" (bacteriology `Озика мухут`): a header with «1 Анализ расходи литр» and «1000мл сувдаги сўхой препарат»;
 *   a row with text only is a test type (section), the rows under it are media with liters per analysis and grams of
 *   dry powder per liter. The workbook's «Расход жами мл» column really holds liters, so only these two inputs are used.
 */

export interface SheetRows {
  name: string;
  rows: (string[] & { readonly sourceRow?: number })[];
}

export interface ImportedLine {
  name: string;
  unit: string | null;
  sourceRow: number;
  /** standard: amount per analysis in the workbook's unit */
  amount?: number;
  /** medium: liters of prepared medium per analysis */
  mediumLiters?: number;
  /** medium: grams of dry powder per liter */
  powderGramsPerLiter?: number;
}

export interface ImportedBlock {
  key: string;
  sheet: string;
  title: string;
  sourceRow: number;
  kind: 'standard' | 'medium';
  lines: ImportedLine[];
  /** Other sheets holding the very same block (monthly copies of one norm table). */
  alsoIn: string[];
}

export const MAX_IMPORT_BLOCKS = 300;
export const MAX_IMPORT_LINES = 60;

/** Number from a cell: "0,008", "0.008", " 28.5 " → number; anything else → null. */
export const cellNumber = (text: string | undefined): number | null => {
  const t = (text ?? '').trim().replace(/\s/g, '').replace(',', '.');
  if (!/^-?\d+(\.\d+)?(e-?\d+)?$/i.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};

/** For matching names: lower case, ё→е, quotes / punctuation dropped, spaces collapsed. */
export const normalizeName = (text: string): string =>
  text
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[«»"“”'‘’`]/g, '')
    .replace(/[.,;:()\[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Share of common words (Jaccard) between two names, 0..1. */
export const nameSimilarity = (a: string, b: string): number => {
  const wa = new Set(normalizeName(a).split(' ').filter((w) => w.length > 1));
  const wb = new Set(normalizeName(b).split(' ').filter((w) => w.length > 1));
  if (!wa.size || !wb.size) return 0;
  let common = 0;
  for (const w of wa) if (wb.has(w)) common++;
  return common / (wa.size + wb.size - common);
};

/** Unit from the workbook → a canonical short form ("кг." → "kg", "шт" → "dona"); unknown units are kept as written. */
export const canonicalUnit = (unit: string | null | undefined): string | null => {
  if (!unit) return null;
  const u = normalizeName(unit);
  const map: Record<string, string> = {
    кг: 'kg', kg: 'kg', г: 'g', гр: 'g', g: 'g', gr: 'g',
    шт: 'dona', штук: 'dona', dona: 'dona',
    мл: 'ml', ml: 'ml', л: 'l', l: 'l', литр: 'l',
    пара: 'juft', juft: 'juft', пар: 'juft',
    набор: 'набор', nabor: 'набор', комплект: 'набор', ком: 'набор', test: 'test', тест: 'test',
  };
  return map[u] ?? u;
};

const findCol = (row: string[], re: RegExp): number => row.findIndex((c) => re.test(c));

interface StandardLayout {
  kind: 'standard';
  headerIndex: number;
  numCol: number;
  titleCol: number;
  materialCol: number;
  unitCol: number;
  qtyCol: number;
}
interface MediumLayout {
  kind: 'medium';
  headerIndex: number;
  numCol: number;
  nameCol: number;
  litersCol: number;
  gplCol: number;
}

const detectLayout = (rows: string[][], start: number): StandardLayout | MediumLayout | null => {
  for (let i = start; i < rows.length; i++) {
    const row = rows[i];
    const litersCol = findCol(row, /анализ\s*расход/i);
    const gplCol = findCol(row, /(сувдаги|сухой|сўхой).*(препарат)|1000\s*мл/i);
    if (litersCol >= 0 && gplCol >= 0) {
      const numCol = Math.max(0, findCol(row, /^№/));
      const nameCol = findCol(row, /номлари|наименован|nomi/i);
      return { kind: 'medium', headerIndex: i, numCol, nameCol: nameCol >= 0 ? nameCol : numCol + 1, litersCol, gplCol };
    }
    const materialCol = findCol(row, /^перечень/i);
    const unitCol = findCol(row, /ед\.?\s*изм/i);
    const qtyCol = findCol(row, /^количество/i);
    if (materialCol >= 0 && unitCol >= 0 && qtyCol >= 0) {
      // № and the analysis name sit in the header row just above
      let numCol = 0;
      let titleCol = 1;
      for (let j = Math.max(0, i - 3); j < i; j++) {
        const n = findCol(rows[j], /^№/);
        const t = findCol(rows[j], /наименован/i);
        if (n >= 0) numCol = n;
        if (t >= 0) titleCol = t;
      }
      return { kind: 'standard', headerIndex: i, numCol, titleCol, materialCol, unitCol, qtyCol };
    }
  }
  return null;
};

const isTotal = (text: string): boolean => /^(итого|жами|jami)\b/i.test(text.trim());

const standardBlocks = (sheet: SheetRows, layout: StandardLayout, until: number): ImportedBlock[] => {
  const out: ImportedBlock[] = [];
  let current: ImportedBlock | null = null;
  for (let i = layout.headerIndex + 1; i < until; i++) {
    const row = sheet.rows[i];
    const src = row.sourceRow ?? i + 1;
    const title = (row[layout.titleCol] ?? '').trim();
    const num = cellNumber(row[layout.numCol]);
    if (num !== null && title) {
      current = { key: '', sheet: sheet.name, title, sourceRow: src, kind: 'standard', lines: [], alsoIn: [] };
      out.push(current);
    }
    const material = (row[layout.materialCol] ?? '').trim();
    if (!current || !material) continue;
    if (isTotal(material)) {
      current = null;
      continue;
    }
    const amount = cellNumber(row[layout.qtyCol]);
    if (amount === null || amount <= 0) continue;
    current.lines.push({ name: material, unit: (row[layout.unitCol] ?? '').trim() || null, amount, sourceRow: src });
  }
  return out;
};

const mediumBlocks = (sheet: SheetRows, layout: MediumLayout, until: number): ImportedBlock[] => {
  const out: ImportedBlock[] = [];
  let current: ImportedBlock | null = null;
  for (let i = layout.headerIndex + 1; i < until; i++) {
    const row = sheet.rows[i];
    const src = row.sourceRow ?? i + 1;
    const name = (row[layout.nameCol] ?? '').trim();
    const first = (row[layout.numCol] ?? '').trim();
    const liters = cellNumber(row[layout.litersCol]);
    const gpl = cellNumber(row[layout.gplCol]);
    if (liters === null && gpl === null) {
      // a section: the test type, written in the № column or the name column
      const title = name || first;
      if (title && cellNumber(title) === null && !isTotal(title)) {
        current = { key: '', sheet: sheet.name, title, sourceRow: src, kind: 'medium', lines: [], alsoIn: [] };
        out.push(current);
      }
      continue;
    }
    if (!current || !name || !liters || liters <= 0 || !gpl || gpl <= 0) continue;
    current.lines.push({ name, unit: null, mediumLiters: liters, powderGramsPerLiter: gpl, sourceRow: src });
  }
  return out;
};

const signature = (b: ImportedBlock): string =>
  `${b.kind}|${normalizeName(b.title)}|${b.lines.map((l) => `${normalizeName(l.name)}:${l.amount ?? ''}:${l.mediumLiters ?? ''}:${l.powderGramsPerLiter ?? ''}`).join(';')}`;

/**
 * Every norm block of every recognised sheet, in file order. Blocks repeated in several sheets (monthly copies)
 * are returned once, with the other sheets in `alsoIn`. Blocks without lines are dropped.
 */
export const parseNormSheets = (sheets: SheetRows[]): ImportedBlock[] => {
  const all: ImportedBlock[] = [];
  for (const sheet of sheets) {
    let start = 0;
    // a sheet can hold several tables, each with its own header (ПЦР гепатит)
    const layouts: (StandardLayout | MediumLayout)[] = [];
    for (;;) {
      const layout = detectLayout(sheet.rows, start);
      if (!layout) break;
      layouts.push(layout);
      start = layout.headerIndex + 1;
    }
    layouts.forEach((layout, idx) => {
      const until = layouts[idx + 1]?.headerIndex ?? sheet.rows.length;
      // a standard header has a second header row above it; stop the previous table before that row
      const end = layouts[idx + 1]?.kind === 'standard' ? Math.max(layout.headerIndex + 1, until - 1) : until;
      all.push(...(layout.kind === 'standard' ? standardBlocks(sheet, layout, end) : mediumBlocks(sheet, layout, end)));
    });
  }
  const seen = new Map<string, ImportedBlock>();
  const out: ImportedBlock[] = [];
  for (const block of all) {
    if (!block.lines.length) continue;
    const sig = signature(block);
    const first = seen.get(sig);
    if (first) {
      if (!first.alsoIn.includes(block.sheet) && first.sheet !== block.sheet) first.alsoIn.push(block.sheet);
      continue;
    }
    seen.set(sig, block);
    block.lines = block.lines.slice(0, MAX_IMPORT_LINES);
    block.key = `${out.length + 1}`;
    out.push(block);
    if (out.length >= MAX_IMPORT_BLOCKS) break;
  }
  return out;
};

/** Best match by name: exact normalized name first, then the highest word overlap ≥ `min`. */
export const bestMatch = <T extends { id: string; name: string }>(name: string, candidates: T[], min = 0.5): { item: T; score: number } | null => {
  const n = normalizeName(name);
  const exact = candidates.find((c) => normalizeName(c.name) === n);
  if (exact) return { item: exact, score: 1 };
  let best: { item: T; score: number } | null = null;
  for (const c of candidates) {
    const score = nameSimilarity(name, c.name);
    if (score >= min && (!best || score > best.score)) best = { item: c, score };
  }
  return best;
};
