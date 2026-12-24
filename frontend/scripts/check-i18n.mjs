// Verifies that every translation key used in the app exists in every locale file,
// and that all locale files have the same key set.  Usage: node scripts/check-i18n.mjs
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const locales = ['uz', 'uz-cyrl', 'ru', 'en', 'tr']
const flatten = (obj, prefix = '') =>
  Object.entries(obj).flatMap(([k, v]) => (v && typeof v === 'object' ? flatten(v, `${prefix}${k}.`) : [`${prefix}${k}`]))
const files = (dir) =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f)
    return statSync(p).isDirectory() ? files(p) : /\.(vue|ts)$/.test(f) ? [p] : []
  })

const used = new Set()
const KEY = /['`]((?:app|nav|common|table|auth|password|profile|person|avatar|validation|errors|errorPage|realtime|export|enums|weekdays|weekdaysShort|dashboard|reports|patients|visits|staff|doctor|doctors|departments|branches|services|queues|payments|receipt|registrar|checkout|doctorCabinet|kiosk|display|voice|loginHistory|audit|settings|toast|contracts|verify|roles|permissions|dayClose|orgContracts|guaranteeLetters|labResults|reagents|labControl|laboratory|equipment|feedback|packages|contractDocs|labSettings|verifyResult|patientImport|contactPanel|systemUpdate|website|appointments|medicalRecords|twoFactor|staffBot)\.[A-Za-z0-9_.]+)['`]/g
for (const f of files(join(root, 'app'))) {
  for (const m of readFileSync(f, 'utf8').matchAll(KEY)) used.add(m[1])
}
let failed = false
const sets = {}
for (const l of locales) {
  sets[l] = new Set(flatten(JSON.parse(readFileSync(join(root, 'i18n/locales', `${l}.json`), 'utf8'))))
  const missing = [...used].filter((k) => !sets[l].has(k) && ![...sets[l]].some((s) => s.startsWith(`${k}.`)))
  if (missing.length) {
    failed = true
    console.error(`[${l}] missing ${missing.length} keys:\n  ${missing.join('\n  ')}`)
  }
}
// Every locale must have exactly the same keys as the reference (first) locale, and identical {placeholders}.
const flatValues = (obj, prefix = '') =>
  Object.entries(obj).flatMap(([k, v]) => (v && typeof v === 'object' ? flatValues(v, `${prefix}${k}.`) : [[`${prefix}${k}`, String(v)]]))
const placeholders = (s) => [...new Set(s.match(/\{[^}]+\}/g) ?? [])].sort().join(' ')
const values = {}
for (const l of locales) values[l] = new Map(flatValues(JSON.parse(readFileSync(join(root, 'i18n/locales', `${l}.json`), 'utf8'))))
const ref = locales[0]
for (const l of locales.slice(1)) {
  const onlyRef = [...sets[ref]].filter((k) => !sets[l].has(k))
  const onlyL = [...sets[l]].filter((k) => !sets[ref].has(k))
  if (onlyRef.length || onlyL.length) {
    failed = true
    console.error(`${ref} vs ${l}\n  only in ${ref}: ${onlyRef.join(', ')}\n  only in ${l}: ${onlyL.join(', ')}`)
  }
  const bad = [...values[ref]].filter(([k, v]) => values[l].has(k) && placeholders(v) !== placeholders(values[l].get(k))).map(([k]) => k)
  if (bad.length) {
    failed = true
    console.error(`${ref} vs ${l}: placeholder mismatch in ${bad.join(', ')}`)
  }
}
const a = ref
console.log(failed ? 'i18n check FAILED' : `i18n check OK (${used.size} keys used, ${sets[a].size} defined)`)
process.exit(failed ? 1 : 0)
