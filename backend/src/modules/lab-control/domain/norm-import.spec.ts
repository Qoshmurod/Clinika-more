import { bestMatch, canonicalUnit, cellNumber, normalizeName, parseNormSheets, SheetRows } from './norm-import';

const sheet = (name: string, rows: string[][]): SheetRows => ({
  name,
  rows: rows.map((r, i) => Object.defineProperty([...r], 'sourceRow', { value: i + 1 }) as string[] & { sourceRow: number }),
});

const W = (cells: Record<number, string>, width = 11): string[] => Array.from({ length: width }, (_, i) => cells[i] ?? '');

// shape of «материал сарфи меъёри» (virology)
const virology = sheet('материал сарфи меъёри', [
  W({ 1: '"Утверждаю"' }),
  W({ 0: '№', 1: 'Наименования исследовании', 2: 'Исполнители работ, должност', 5: 'Прямые затраты на материалы' }),
  W({ 5: 'Перечень', 6: 'Ед. измер.', 7: 'Количество (гр,мл, раз,шт)', 8: 'Тахлил сони' }),
  W({ 0: '1', 1: 'Забор крови и определение вирусного гепатита В', 2: 'Зав.лаб.', 4: '60', 5: 'Диагностический тест-набор', 6: 'набор', 7: '0.008' }),
  W({ 2: 'Врач', 4: '120', 5: 'Вата', 6: 'кг.', 7: '0.001' }),
  W({ 2: 'Лаборант', 4: '30', 5: 'Спирт', 6: 'кг.', 7: '0,01' }),
  W({ 5: 'Перчатки', 6: 'пара', 7: '2' }),
  W({ 5: 'Итого' }),
  W({ 0: '2', 1: 'Забор крови и определение вирусного гепатита С', 5: 'Диагностический тест-набор', 6: 'набор', 7: '0.008' }),
  W({ 5: 'Шприц', 6: 'шт.', 7: '1' }),
  W({ 5: 'Итого' }),
  W({ 1: 'Лаборатория булими бошлиги:', 7: 'А.Б.Фамилия' }),
]);

// shape of the bacteriology culture media sheets (two identical monthly sheets)
const mediaRows = [
  W({ 0: 'Бактериология лабораториясида сарфланган озука мухид' }, 8),
  W({ 0: '№', 1: 'Ср. номлари', 2: '1 Анализ расходи литр', 3: 'Анализ сони', 4: 'Расход жами мл', 5: '1000мл сувдаги сўхой препарат', 6: 'Жами', 7: 'Расход жами кг' }, 8),
  W({ 0: 'Стерильность хирургичиского материал' }, 8),
  W({ 0: '11', 1: 'Ср.Тиогликолевая', 2: '0.02', 3: '10', 4: '0.2', 5: '28.8', 6: '5.76', 7: '0.00576' }, 8),
  W({ 0: '10', 1: 'Бульон сабуро', 2: '0.02', 3: '10', 4: '0.2', 5: '30', 6: '6', 7: '0.006' }, 8),
  W({ 0: 'Вода на сан-показательную флору' }, 8),
  W({ 0: '19', 1: 'Лактозный бульон Эйкмана', 2: '0.035', 3: '6', 4: '0.21', 5: '28.5', 6: '5.985', 7: '0.005985' }, 8),
  W({ 0: '3', 1: 'Ср.  эндо', 2: '0.045', 4: '0', 5: '41.5', 6: '0', 7: '0' }, 8),
  W({ 1: 'П. Стафилококка', 4: '0', 6: '0', 7: '0' }, 8),
  W({ 0: '1', 1: 'Питателный  агар', 2: '0.015', 4: '0', 5: '28', 6: '0', 7: '0' }, 8),
];

describe('norm import', () => {
  it('reads numbers with comma or dot', () => {
    expect(cellNumber('0,008')).toBe(0.008);
    expect(cellNumber(' 28.5 ')).toBe(28.5);
    expect(cellNumber('шт.')).toBeNull();
    expect(cellNumber('')).toBeNull();
  });

  it('normalizes names and units', () => {
    expect(normalizeName('«ДНК-сорб-С-М»  Комплект')).toBe('днк-сорб-с-м комплект');
    expect(canonicalUnit('кг.')).toBe('kg');
    expect(canonicalUnit('шт')).toBe('dona');
    expect(canonicalUnit('пара')).toBe('juft');
    expect(canonicalUnit('флакон')).toBe('флакон');
  });

  it('reads standard norm blocks up to «Итого»', () => {
    const blocks = parseNormSheets([virology]);
    expect(blocks).toHaveLength(2);
    expect(blocks[0]).toMatchObject({ kind: 'standard', title: 'Забор крови и определение вирусного гепатита В', sourceRow: 4 });
    expect(blocks[0].lines.map((l) => [l.name, l.unit, l.amount])).toEqual([
      ['Диагностический тест-набор', 'набор', 0.008],
      ['Вата', 'кг.', 0.001],
      ['Спирт', 'кг.', 0.01],
      ['Перчатки', 'пара', 2],
    ]);
    expect(blocks[1].lines).toHaveLength(2);
  });

  it('reads culture media sections with liters and g/l, once for identical monthly sheets', () => {
    const blocks = parseNormSheets([sheet('Ян', mediaRows), sheet('фев', mediaRows)]);
    expect(blocks.map((b) => b.title)).toEqual(['Стерильность хирургичиского материал', 'Вода на сан-показательную флору', 'П. Стафилококка']);
    expect(blocks[0].alsoIn).toEqual(['фев']);
    expect(blocks[1].lines[0]).toMatchObject({ name: 'Лактозный бульон Эйкмана', mediumLiters: 0.035, powderGramsPerLiter: 28.5 });
    expect(blocks[2].lines[0]).toMatchObject({ name: 'Питателный  агар', mediumLiters: 0.015, powderGramsPerLiter: 28 });
  });

  it('ignores sheets without a known header', () => {
    expect(parseNormSheets([sheet('Ходим', [W({ 1: 'IFA Anti-HCV', 2: 'tahlil' })])])).toEqual([]);
  });

  it('matches names exactly or by shared words', () => {
    const list = [
      { id: '1', name: 'Spirt' },
      { id: '2', name: 'Наконечники с фильтром 200 мкл' },
    ];
    expect(bestMatch('СПИРТ', [{ id: 'x', name: 'Спирт' }])?.score).toBe(1);
    expect(bestMatch('Наконечники с фильтром 20-200мкл', list)).toBeNull();
    expect(bestMatch('Наконечники с фильтром 200 мкл.', list)?.item.id).toBe('2');
  });
});
