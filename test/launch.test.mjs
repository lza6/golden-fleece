import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { superviseLoop, cleanupPidFile } from '../scripts/launch.mjs';

function makeChild(pid, code, ranMs, clock) {
  return {
    pid,
    on(ev, fn) {
      if (ev !== 'exit') return;
      queueMicrotask(() => queueMicrotask(() => { clock.t += ranMs; fn(code, null); }));
    },
  };
}

test('superviseLoop: exit code 0 ends supervision without restarting', async () => {
  const clock = { t: 0 };
  const waits = [];
  const logs = [];
  let spawns = 0;
  await superviseLoop({
    spawnServer: () => { spawns++; return makeChild(7, 0, 1000, clock); },
    log: (m) => logs.push(m),
    now: () => clock.t,
    wait: async (ms) => { waits.push(ms); },
  });
  assert.equal(spawns, 1);
  assert.deepEqual(waits, []);
  assert.ok(logs.some((l) => l.includes('exited cleanly')));
});

test('superviseLoop: crashes back off exponentially and a healthy run resets the backoff', async () => {
  const clock = { t: 1000 };
  const behaviors = [
    { code: 1, ranMs: 10 },
    { code: 1, ranMs: 10 },
    { code: 1, ranMs: 130000 },
    { code: 0, ranMs: 50 },
  ];
  let i = 0;
  const waits = [];
  const logs = [];
  await superviseLoop({
    spawnServer: () => {
      const b = behaviors[Math.min(i++, behaviors.length - 1)];
      return makeChild(100 + i, b.code, b.ranMs, clock);
    },
    log: (m) => logs.push(m),
    now: () => clock.t,
    wait: async (ms) => { waits.push(ms); },
  });
  assert.deepEqual(waits, [5000, 10000, 5000]);
  assert.equal(logs.filter((l) => l.includes('exited unexpectedly')).length, 3);
});

test('cleanupPidFile: only the owner removes the pid file', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gf-launch-'));
  const file = path.join(dir, 'launch.pid');
  fs.writeFileSync(file, '222');
  cleanupPidFile(file, 111);
  assert.ok(fs.existsSync(file), 'a non-owner must leave the file alone');
  cleanupPidFile(file, 222);
  assert.equal(fs.existsSync(file), false);
  fs.rmSync(dir, { recursive: true, force: true });
});
