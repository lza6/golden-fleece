import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
process.chdir(ROOT);
const PORT = 43110;

fs.mkdirSync(path.join(ROOT, 'logs'), { recursive: true });
const logFile = path.join(ROOT, 'logs', 'launch.log');
const log = (msg) => fs.appendFileSync(logFile, `[${new Date().toISOString()}] launch: ${msg}\n`);

function alive() {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port: PORT, path: '/api/health', timeout: 1500 }, (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
  });
}

function openBrowser() {
  try {
    spawn('cmd', ['/c', 'start', '', `http://127.0.0.1:${PORT}`], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  } catch { /* headless environments */ }
}

async function main() {
  if (await alive()) { log('server already running, opening dashboard'); openBrowser(); return; }

  if (!fs.existsSync(path.join(ROOT, 'node_modules', 'playwright-core'))) {
    log('dependencies missing, running npm ci...');
    const nodeDir = path.dirname(process.execPath);
    const localNpm = path.join(nodeDir, process.platform === 'win32' ? 'npm.cmd' : 'npm');
    const npm = fs.existsSync(localNpm) ? localNpm : process.platform === 'win32' ? 'npm.cmd' : 'npm';
    let r = spawnSync(npm, ['ci', '--omit=dev', '--no-audit', '--no-fund'], { cwd: ROOT, stdio: 'ignore', shell: true, timeout: 600000 });
    log('npm ci exit=' + r.status);
    if (!fs.existsSync(path.join(ROOT, 'node_modules', 'playwright-core'))) {
      r = spawnSync(npm, ['install', '--omit=dev', '--no-audit', '--no-fund'], { cwd: ROOT, stdio: 'ignore', shell: true, timeout: 600000 });
      log('npm install exit=' + r.status);
    }
    if (!fs.existsSync(path.join(ROOT, 'node_modules', 'playwright-core'))) { log('dependency install failed'); return; }
  }

  const child = spawn(process.execPath, [path.join(ROOT, 'server', 'main.mjs')], { cwd: ROOT, detached: true, stdio: 'ignore', windowsHide: true });
  child.unref();
  log('server spawned pid=' + child.pid);

  let up = false;
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 500));
    if (await alive()) { up = true; break; }
  }
  log(up ? 'server is up' : 'server did not answer within 20s (see logs/app-*.log)');
  if (up) openBrowser();
}

main().catch((e) => log('ERR ' + (e?.stack || e)));
