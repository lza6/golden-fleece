import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
process.chdir(ROOT);
const PORT = 43110;
const SUPERVISE = process.argv.includes('--supervise');

fs.mkdirSync(path.join(ROOT, 'logs'), { recursive: true });
const logFile = path.join(ROOT, 'logs', 'launch.log');
const log = (msg) => fs.appendFileSync(logFile, `[${new Date().toISOString()}] launch: ${msg}\n`);
// failures are visible: the VBS window is hidden, so pop a message box too
function notify(msg) {
  log(msg);
  try {
    const ps = `Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.MessageBox]::Show('${msg.replace(/'/g, "''")}', '金羊毛') | Out-Null`;
    spawn('powershell', ['-NoProfile', '-Command', ps], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  } catch { /* best effort */ }
}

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

// supervisor: stays resident and respawns the server when it exits unexpectedly;
// a clean exit (code 0 — stop.ps1 / shutdown API / port already taken) ends supervision
export function cleanupPidFile(pidFile, selfPid) {
  try {
    // only the owner removes the file — a losing second supervisor must not delete the winner's pid
    if (fs.readFileSync(pidFile, 'utf8').trim() === String(selfPid)) fs.unlinkSync(pidFile);
  } catch { /* ignore */ }
}

function readPidFile(file) {
  try {
    const n = parseInt(fs.readFileSync(file, 'utf8').trim(), 10);
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

function pidAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e?.code === 'EPERM';
  }
}

// exported for tests: supervision loop with injectable spawn/clock
export async function superviseLoop({ spawnServer, log: logFn = log, now = () => Date.now(), wait = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const spawnOne = spawnServer || (() => spawn(process.execPath, [path.join(ROOT, 'server', 'main.mjs')], { cwd: ROOT, stdio: 'ignore', windowsHide: true }));
  let backoffMs = 5000;
  for (;;) {
    const startedAt = now();
    const child = spawnOne();
    logFn('server spawned pid=' + child.pid);
    const exit = await new Promise((resolve) => {
      child.on('exit', (code, signal) => resolve({ code, signal }));
      child.on('error', (e) => resolve({ code: -1, signal: String(e?.message || e).slice(0, 120) }));
    });
    const ranSec = Math.round((now() - startedAt) / 1000);
    if (exit.code === 0) { logFn(`server exited cleanly after ${ranSec}s, supervisor stopping`); return; }
    if (ranSec >= 120) backoffMs = 5000; // it had been healthy — retry fast again
    logFn(`server exited unexpectedly (code=${exit.code} signal=${exit.signal} ran=${ranSec}s), restarting in ${Math.round(backoffMs / 1000)}s`);
    await wait(backoffMs);
    backoffMs = Math.min(backoffMs * 2, 60000);
  }
}

async function supervise() {
  fs.mkdirSync(path.join(ROOT, 'data'), { recursive: true });
  const pidFile = path.join(ROOT, 'data', 'launch.pid');
  const existing = readPidFile(pidFile);
  if (existing && existing !== process.pid && pidAlive(existing)) {
    log(`supervisor already running pid=${existing}, not starting another`);
    return;
  }
  fs.writeFileSync(pidFile, String(process.pid));
  process.on('exit', () => cleanupPidFile(pidFile, process.pid));
  log('supervisor started pid=' + process.pid);
  await superviseLoop();
}

async function main() {
  if (SUPERVISE) return supervise();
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
    if (!fs.existsSync(path.join(ROOT, 'node_modules', 'playwright-core'))) { notify('金羊毛启动失败：依赖安装失败（npm ci / npm install）。请检查网络后重试；日志见 logs/launch.log'); return; }
  }

  const pidFile = path.join(ROOT, 'data', 'launch.pid');
  const existingSup = readPidFile(pidFile);
  if (existingSup && pidAlive(existingSup)) {
    log('supervisor already running pid=' + existingSup);
  } else {
    const supervisor = spawn(process.execPath, [fileURLToPath(import.meta.url), '--supervise'], { cwd: ROOT, detached: true, stdio: 'ignore', windowsHide: true });
    supervisor.unref();
    log('supervisor spawned pid=' + supervisor.pid);
  }

  let up = false;
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 500));
    if (await alive()) { up = true; break; }
  }
  log(up ? 'server is up' : 'server did not answer within 20s (see logs/app-*.log)');
  if (!up) notify('金羊毛启动失败：本地服务 20 秒内没有就绪。日志见 logs/app-*.log 与 logs/launch.log');
  if (up) openBrowser();
}

const isMain = !!process.argv[1] && path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();
if (isMain) main().catch((e) => log('ERR ' + (e?.stack || e)));
