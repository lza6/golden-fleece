// verify/run.mjs — runs the sampled property checks; when the 100x ledger dir
// exists (real project tree, not the mutation copy) its output is teed to
// .100x/must-not-break/properties.txt. Exit code always mirrors the test run.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const r = spawnSync(process.execPath, ['--test', path.join('verify', 'properties.test.mjs')], { encoding: 'utf8' });
process.stdout.write(r.stdout || '');
process.stderr.write(r.stderr || '');

const outDir = path.join('.100x', 'must-not-break');
if (fs.existsSync(outDir)) {
  fs.writeFileSync(path.join(outDir, 'properties.txt'), (r.stdout || '') + (r.stderr || ''));
}
process.exit(r.status ?? 1);
