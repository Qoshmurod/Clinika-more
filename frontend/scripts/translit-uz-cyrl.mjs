// Generates i18n/locales/uz-cyrl.json from uz.json (Uzbek Latin → Cyrillic).
// Usage: node scripts/translit-uz-cyrl.mjs — then review the warnings and fix uz-cyrl.json by hand.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const src = JSON.parse(readFileSync(join(root, 'i18n/locales/uz.json'), 'utf8'))

// Tokens kept verbatim (brands, codes, units). Matched as whole words, case-sensitive.
// TELEGRAM, BOT, TOKEN: the TELEGRAM_BOT_TOKEN variable name (split at the underscores)
const PROTECTED = ['SAM', 'TELEGRAM', 'BOT', 'TOKEN', 'Excel', 'PDF', 'pdf', 'xlsx', 'QR', 'UZS', 'IP', 'OS', 'ID', 'E-mail', 'Email', 'JSON', 'A4', 'Socket.IO', 'WebSocket', 'Wi-Fi', 'JPG', 'PNG', 'WEBP', 'MB', 'User', 'agent', 'CARD', 'admin', 'Google', 'Authenticator', 'Microsoft']
// Whole-word exceptions where rule-based output would be wrong.
// Rule-based output is wrong where a digraph rule fires across a morpheme boundary (-yat|-siz, Ob|yekt) — keep these here,
// never hand-edit uz-cyrl.json: the committed file must equal the generator output.
const EXCEPTIONS = {
  Dashboard: 'Дашборд', dashboard: 'дашборд',
  Kiosk: 'Киоск', kiosk: 'киоск',
  Muvaffaqiyatsiz: 'Муваффақиятсиз', muvaffaqiyatsiz: 'муваффақиятсиз',
  Obyekt: 'Объект', obyekt: 'объект',
}
// Digraphs & apostrophes first (order matters), then single letters.
const RULES = [
  [/O[‘'ʻ’]/g, 'Ў'], [/o[‘'ʻ’]/g, 'ў'],
  [/G[‘'ʻ’]/g, 'Ғ'], [/g[‘'ʻ’]/g, 'ғ'],
  [/SH/g, 'Ш'], [/Sh/g, 'Ш'], [/sh/g, 'ш'],
  [/CH/g, 'Ч'], [/Ch/g, 'Ч'], [/ch/g, 'ч'],
  [/YO/g, 'Ё'], [/Yo/g, 'Ё'], [/yo/g, 'ё'],
  [/YU/g, 'Ю'], [/Yu/g, 'Ю'], [/yu/g, 'ю'],
  [/YA/g, 'Я'], [/Ya/g, 'Я'], [/ya/g, 'я'],
  [/YE/g, 'Е'], [/Ye/g, 'Е'], [/ye/g, 'е'],
  [/TS/g, 'Ц'], [/Ts/g, 'Ц'], [/ts/g, 'ц'],
  [/^E/u, 'Э'], [/^e/u, 'э'], // word-initial e → э
  [/[’'ʼ‘]/g, 'ъ'], // tutuq belgisi (ma'lumot → маълумот)
]
const LETTERS = {
  A: 'А', B: 'Б', D: 'Д', E: 'Е', F: 'Ф', G: 'Г', H: 'Ҳ', I: 'И', J: 'Ж', K: 'К', L: 'Л', M: 'М', N: 'Н', O: 'О', P: 'П', Q: 'Қ', R: 'Р', S: 'С', T: 'Т', U: 'У', V: 'В', X: 'Х', Y: 'Й', Z: 'З',
  a: 'а', b: 'б', d: 'д', e: 'е', f: 'ф', g: 'г', h: 'ҳ', i: 'и', j: 'ж', k: 'к', l: 'л', m: 'м', n: 'н', o: 'о', p: 'п', q: 'қ', r: 'р', s: 'с', t: 'т', u: 'у', v: 'в', x: 'х', y: 'й', z: 'з',
}

const warnings = []
const translitWord = (w) => {
  if (PROTECTED.includes(w) || /^[A-Z]{1,2}$/.test(w)) return w // 1–2 Latin capitals are codes (queue prefix, passport series)
  if (EXCEPTIONS[w]) return EXCEPTIONS[w]
  let s = w
  for (const [re, to] of RULES) s = s.replace(re, to)
  return s.replace(/[A-Za-z]/g, (ch) => LETTERS[ch] ?? ch)
}
const translit = (text, path) => {
  // Keep {placeholders}, @:(links) and | plural separators intact; transliterate the rest word by word.
  const out = text.replace(/(\{\w+\}|@:\([^)]+\)|\|)|([\p{L}][\p{L}’'ʻʼ‘]*(?:[.-][\p{L}]+)*)/gu, (m, keep, word) => (keep ? keep : translitWord(word)))
  const leftover = out.replace(/\{\w+\}/g, '').match(/[A-Za-z]{2,}/g)?.filter((x) => !PROTECTED.includes(x) && !/^[A-Z]{1,2}$/.test(x))
  if (leftover?.length) warnings.push(`${path}: latin left → ${[...new Set(leftover)].join(', ')}`)
  return out
}
const walk = (obj, path = '') =>
  Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, typeof v === 'string' ? translit(v, path + k) : walk(v, `${path}${k}.`)]))

// Self-test: words where a rule fires across a morpheme boundary; a wrong form here means EXCEPTIONS needs an entry.
const CHECKS = {
  Muvaffaqiyatsiz: 'Муваффақиятсиз', // not Муваффақияциз (ts→ц must not cross -yat|-siz)
  Obyekt: 'Объект', // not Обект (ye→е must not swallow the y of Ob-yekt)
  Deaktivatsiya: 'Деактивация',
  Autentifikatsiya: 'Аутентификация',
  "Bo‘limlar": 'Бўлимлар',
  "Ma’lumot": 'Маълумот',
  "E’lon": 'Эълон',
  "yo‘q": 'йўқ',
  Yangi: 'Янги',
  JSHSHIR: 'ЖШШИР',
}
const broken = Object.entries(CHECKS).filter(([w, want]) => translitWord(w) !== want)
if (broken.length) {
  for (const [w, want] of broken) console.error(`self-test failed: ${w} → ${translitWord(w)} (expected ${want})`)
  process.exit(1)
}

writeFileSync(join(root, 'i18n/locales/uz-cyrl.json'), JSON.stringify(walk(src), null, 2) + '\n')
console.log(`uz-cyrl.json written (${warnings.length} warnings)`)
for (const w of warnings) console.warn('  ' + w)
