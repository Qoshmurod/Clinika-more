import { Gender } from '../../common/constants/enums';
import { ObjectKind } from '../../modules/sampling-acts/domain/act-rules';

/** Everything here is invented for trying the program: names, prices, norms and ranges are not reference data. */

export interface DemoReagent {
  name: string;
  unit: string;
  /** Smallest amount one package holds. */
  pack: number;
  /** So‘m per unit. */
  price: number;
  /** Service code → use per test; empty = written off by hand. */
  norms: Record<string, number>;
  /** Days until the first batch expires. */
  expiresIn: number;
  /** The second receipt is too small, so the stock ends below the minimum. */
  low?: boolean;
  writeoff?: boolean;
}

export const DEMO_REAGENTS: DemoReagent[] = [
  { name: 'Gematologiya eritmasi (namuna)', unit: 'ml', pack: 500, price: 180, norms: { 'LAB-001': 25 }, expiresIn: 200 },
  { name: 'Vakuumli probirka, binafsha (namuna)', unit: 'dona', pack: 50, price: 1800, norms: { 'LAB-001': 1, 'LAB-004': 1 }, expiresIn: 240, writeoff: true },
  { name: 'Vakuumli probirka, qizil (namuna)', unit: 'dona', pack: 50, price: 1700, norms: { 'LAB-003': 1 }, expiresIn: 240 },
  { name: 'Siydik test-tasmasi (namuna)', unit: 'dona', pack: 25, price: 2500, norms: { 'LAB-002': 1 }, expiresIn: 20 },
  { name: 'Siydik idishi (namuna)', unit: 'dona', pack: 50, price: 900, norms: { 'LAB-002': 1 }, expiresIn: 400 },
  { name: 'Glyukoza reagenti (namuna)', unit: 'ml', pack: 50, price: 950, norms: { 'LAB-003': 1, 'LAB-004': 1 }, expiresIn: 90, low: true },
  { name: 'HbA1c reagenti (namuna)', unit: 'ml', pack: 20, price: 6200, norms: { 'LAB-004': 0.6 }, expiresIn: 120 },
  { name: 'Biokimyo nazorat zardobi (namuna)', unit: 'ml', pack: 5, price: 24000, norms: { 'LAB-003': 0.05 }, expiresIn: 60 },
  { name: 'Spirtli salfetka (namuna)', unit: 'dona', pack: 100, price: 150, norms: { 'LAB-001': 2, 'LAB-003': 2, 'LAB-004': 2 }, expiresIn: 500 },
  { name: 'Nitril qo‘lqop (namuna)', unit: 'juft', pack: 50, price: 1100, norms: {}, expiresIn: 20 },
];

interface DemoLabTest {
  service: string;
  code: string;
  name: string;
  unit: string;
  decimals: number;
  ranges: { gender?: Gender; low?: number; high?: number; label: string }[];
}
const LABEL = 'Namuna';

export const DEMO_LAB_TESTS: DemoLabTest[] = [
  { service: 'LAB-001', code: 'HGB', name: 'Gemoglobin', unit: 'g/L', decimals: 0, ranges: [{ gender: Gender.MALE, low: 130, high: 170, label: LABEL }, { gender: Gender.FEMALE, low: 120, high: 150, label: LABEL }] },
  { service: 'LAB-001', code: 'RBC', name: 'Eritrotsitlar', unit: '10¹²/L', decimals: 2, ranges: [{ low: 4, high: 5.5, label: LABEL }] },
  { service: 'LAB-001', code: 'WBC', name: 'Leykotsitlar', unit: '10⁹/L', decimals: 1, ranges: [{ low: 4, high: 9, label: LABEL }] },
  { service: 'LAB-001', code: 'PLT', name: 'Trombotsitlar', unit: '10⁹/L', decimals: 0, ranges: [{ low: 150, high: 400, label: LABEL }] },
  { service: 'LAB-004', code: 'GLU', name: 'Glyukoza', unit: 'mmol/L', decimals: 1, ranges: [{ low: 3.9, high: 6.1, label: LABEL }] },
  { service: 'LAB-004', code: 'HBA1C', name: 'Glikirlangan gemoglobin', unit: '%', decimals: 1, ranges: [{ high: 6, label: LABEL }] },
];

export const DEMO_SAMPLING_ACTS: { daysAgo: number; organization: string; objectName: string; address: string; samples: { kind: ObjectKind; name: string; samplingPoint?: string; amount?: string }[] }[] = [
  {
    daysAgo: 9, organization: 'Namuna bog‘cha', objectName: 'Oshxona', address: 'Namuna ko‘chasi, 1',
    samples: [
      { kind: 'WATER', name: 'Ichimlik suvi', samplingPoint: 'Oshxona jo‘mragi', amount: '500 ml' },
      { kind: 'SWAB', name: 'Kesish taxtasi yuvindisi', samplingPoint: 'Go‘sht sexi', amount: '100 sm²' },
    ],
  },
  { daysAgo: 4, organization: 'Namuna non sexi', objectName: 'Ishlab chiqarish', address: 'Namuna ko‘chasi, 12', samples: [{ kind: 'FOOD', name: 'Bulochka', samplingPoint: 'Tayyor mahsulot', amount: '400 g' }] },
  {
    daysAgo: 1, organization: 'Namuna klinika', objectName: 'Operatsiya xonasi', address: 'Namuna ko‘chasi, 25',
    samples: [
      { kind: 'AIR', name: 'Xona havosi', samplingPoint: 'Ish boshlanishidan oldin', amount: '250 l' },
      { kind: 'STERILITY', name: 'Asboblar to‘plami', amount: '2 dona' },
    ],
  },
];
