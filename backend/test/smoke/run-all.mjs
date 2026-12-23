// Runs every smoke test one after another against a running backend with the demo seed; exit code 1 when any fails:
//   node test/smoke/run-all.mjs        (API_BASE overrides http://localhost:4000/api/v1)
// Development databases only: the tests add patients, payments and accounts.
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('.', import.meta.url));
// These open branches of their own; the last one also calls every endpoint, public throttled ones too
const LAST = ['branch-modules.smoke.mjs', 'branches.smoke.mjs'];
const files = [...readdirSync(dir).filter((f) => f.endsWith('.smoke.mjs') && !LAST.includes(f)).sort(), 'realtime-rooms.mjs', ...LAST];

const failed = files.filter((file) => spawnSync(process.execPath, [file], { cwd: dir, stdio: 'inherit' }).status !== 0);
console.log(failed.length ? `\n${failed.length} of ${files.length} failed: ${failed.join(', ')}` : `\nAll ${files.length} smoke tests passed`);
process.exitCode = failed.length ? 1 : 0;
