import { chromium } from 'playwright-core';
import { execFile } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';

export function findChromePath() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    process.env.LOCALAPPDATA && `${process.env.LOCALAPPDATA}/Google/Chrome/Application/chrome.exe`,
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  ].filter(Boolean);
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) return p;
    } catch { /* keep scanning */ }
  }
  return null;
}

export function countChromeProcesses() {
  return new Promise((resolve) => {
    execFile('tasklist', ['/FO', 'CSV', '/FI', 'IMAGENAME eq chrome.exe'], { timeout: 5000, windowsHide: true }, (err, stdout) => {
      if (err) return resolve(null);
      const lines = String(stdout).split(/\r?\n/).filter((l) => l.toLowerCase().includes('chrome.exe'));
      resolve(lines.length);
    });
  });
}

export function probeCdpPort(port, timeoutMs = 800) {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port, path: '/json/version', timeout: timeoutMs }, (res) => {
      let b = '';
      res.on('data', (d) => (b += d));
      res.on('error', () => resolve(null));
      res.on('end', () => {
        try {
          const j = JSON.parse(b);
          resolve(j.Browser && j.webSocketDebuggerUrl ? { port, browser: j.Browser } : null);
        } catch {
          resolve(null);
        }
      });
    });
    req.on('timeout', () => { req.destroy(); resolve(null); });
    req.on('error', () => resolve(null));
  });
}

const LAUNCH_ARGS = [
  '--window-position=-2400,-2400',
  '--window-size=1280,960',
  '--no-first-run',
  '--no-default-browser-check',
  '--lang=zh-CN',
  '--disable-blink-features=AutomationControlled',
  '--disable-background-timer-throttling',
  '--disable-renderer-backgrounding',
  '--disable-backgrounding-occluded-windows',
];

export class BrowserManager {
  constructor({ profileDir, logger, cdpPorts = [9222, 9223, 9333, 9444] }) {
    this.profileDir = profileDir;
    this.log = logger;
    this.cdpPorts = cdpPorts;
    this.context = null;
    this.page = null;
    this.browser = null;
    this.mode = null;
    this.info = { mode: null, chromePath: null, chromeProcesses: null, attachedPort: null };
  }

  async ensure() {
    if (this._ensuring) return this._ensuring;
    this._ensuring = this._ensure().finally(() => { this._ensuring = null; });
    return this._ensuring;
  }

  async _ensure() {
    // reuse a live context (managed or attached) even if its page was closed
    if (this.context) {
      if (!this.page || this.page.isClosed()) {
        try {
          this.page = this.context.pages()[0] || (await this.context.newPage());
        } catch {
          this.context = null;
          this.page = null;
          this.mode = null;
        }
      }
      if (this.context && this.page) return { context: this.context, page: this.page, mode: this.mode };
    }
    // 1) try to attach to an existing debuggable Chrome
    for (const port of this.cdpPorts) {
      const v = await probeCdpPort(port);
      if (!v) continue;
      try {
        const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 10000 });
        const ctx = browser.contexts()[0];
        if (!ctx) throw new Error('no context on cdp endpoint');
        const page = ctx.pages()[0] || (await ctx.newPage());
        this.browser = browser;
        this.context = ctx;
        this.page = page;
        this.mode = 'attached';
        this.info = { ...this.info, mode: 'attached', attachedPort: port, browser: v.browser };
        this.log?.info('browser', 'attached to existing CDP endpoint', { port, browser: v.browser });
        return { context: ctx, page, mode: this.mode };
      } catch (e) {
        this.log?.warn('browser', 'attach failed, trying next', { port, err: String(e?.message || e).slice(0, 160) });
      }
    }
    // 2) launch our own managed profile with the system Chrome
    const chromePath = findChromePath();
    if (!chromePath) throw new Error('未找到 Chrome / Edge，请先安装 Google Chrome');
    fs.mkdirSync(this.profileDir, { recursive: true });
    this.context = await chromium.launchPersistentContext(this.profileDir, {
      executablePath: chromePath,
      headless: false,
      viewport: null,
      args: LAUNCH_ARGS,
      ignoreDefaultArgs: ['--enable-automation'],
    });
    this.page = this.context.pages()[0] || (await this.context.newPage());
    this.mode = 'managed';
    this.info = { mode: 'managed', chromePath, chromeProcesses: this.info.chromeProcesses, attachedPort: null };
    this.log?.info('browser', 'launched managed chrome profile', { chrome: chromePath });
    return { context: this.context, page: this.page, mode: this.mode };
  }

  async showWindow() {
    const { context, page } = await this.ensure();
    try {
      const cdp = await context.newCDPSession(page);
      const { windowId } = await cdp.send('Browser.getWindowForTarget');
      // a minimized window rejects geometry bounds — restore first, then move
      await cdp.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'normal' } });
      await cdp.send('Browser.setWindowBounds', { windowId, bounds: { left: 140, top: 90, width: 1260, height: 950 } });
      await page.bringToFront().catch(() => {});
      await cdp.detach().catch(() => {});
      this.log?.info('browser', 'window shown on screen');
    } catch (e) {
      this.log?.warn('browser', 'showWindow failed', { err: String(e?.message || e).slice(0, 160) });
    }
  }

  async close() {
    // refs must be gone even if the underlying close hangs — ensure() then starts clean
    const { context, browser, mode } = this;
    this.context = null;
    this.page = null;
    this.browser = null;
    this.mode = null;
    try {
      if (mode === 'managed') await context?.close();
      else if (browser) await browser.close(); // CDP connection: disconnects, never kills the user's Chrome
    } catch { /* ignore */ }
  }
}
