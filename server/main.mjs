import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, DATA_DIR, LOG_DIR, PROFILE_DIR, loadConfig, saveConfig } from './lib/config.mjs';
import { Logger } from './lib/logger.mjs';
import { Store } from './lib/store.mjs';
import { renderSnapshot } from './lib/export.mjs';
import { BrowserManager } from './engine/browser.mjs';
import { Engine } from './engine/loop.mjs';

const WEB_DIST = path.join(ROOT, 'web', 'dist');

const cfg = loadConfig(DATA_DIR);
const logger = new Logger(LOG_DIR, { keepDays: cfg.logKeepDays });
logger.info('server', '金羊毛启动', { node: process.version, port: cfg.port, root: ROOT });

const store = new Store(DATA_DIR, cfg, logger);
const browserManager = new BrowserManager({ profileDir: PROFILE_DIR, logger, cdpPorts: cfg.cdpPorts });
const engine = new Engine({ store, logger, config: cfg, browserManager, onChange: () => schedulePush() });

// ---- snapshot & push ------------------------------------------------------------

function metaSnapshot() {
  const s = store.stats();
  return {
    now: new Date().toISOString(),
    account: store.state.account || engine.account || null,
    engine: {
      running: engine.running,
      needLogin: engine.needLogin,
      phase: engine.phase,
      keyword: engine.currentKeyword,
      lastError: engine.lastError,
      rounds: engine.store.state.rounds,
      likeQueue: engine.likeQueue.length,
      browser: browserManager.info,
    },
    stats: { ...s, likesTotal: Object.values(store.state.likes).reduce((a, d) => a + (d.count || 0), 0) },
    config: {
      port: cfg.port,
      maxChannels: cfg.maxChannels,
      retentionDays: cfg.retentionDays,
      keywords: cfg.keywords,
      interests: cfg.interests,
      like: cfg.like,
      dealThreshold: cfg.dealThreshold,
    },
  };
}

function snapshot() {
  return { ...metaSnapshot(), channels: store.list() };
}

const sseClients = new Set();
let pushTimer = null;
const dirtyChannelIds = new Set();
const removedChannelIds = new Set();

store.onChange = (ids) => {
  for (const id of ids) dirtyChannelIds.add(id);
  schedulePush();
};
store.onRemove = (ids) => {
  for (const id of ids) removedChannelIds.add(id);
  schedulePush();
};

function schedulePush() {
  if (pushTimer) return;
  pushTimer = setTimeout(() => {
    pushTimer = null;
    pushDeltas();
  }, 350);
}

function broadcast(event, data) {
  if (!sseClients.size) return;
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of sseClients) {
    try { res.write(payload); } catch { sseClients.delete(res); }
  }
}

// Steady-state pushes are delta-based: a small meta frame plus only the
// channels that changed. A full frame is sent only when too many changed.
function pushDeltas() {
  if (!sseClients.size) { dirtyChannelIds.clear(); removedChannelIds.clear(); return; }
  broadcast('meta', metaSnapshot());
  if (removedChannelIds.size) {
    broadcast('removed', [...removedChannelIds]);
    removedChannelIds.clear();
  }
  if (!dirtyChannelIds.size) return;
  const changed = [];
  for (const id of dirtyChannelIds) {
    const ch = store.channels.get(id);
    if (ch) changed.push(ch);
  }
  dirtyChannelIds.clear();
  if (changed.length > 400) broadcast('state', snapshot());
  else broadcast('channels', changed);
}

logger.subscribe((line) => {
  const payload = `event: log\ndata: ${line}\n\n`;
  for (const res of sseClients) {
    try { res.write(payload); } catch { sseClients.delete(res); }
  }
});

// ---- http -----------------------------------------------------------------------

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.map': 'application/json',
};

function json(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}

function readBody(req, limit = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new Error('body too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); }
      catch { reject(new Error('invalid json')); }
    });
    req.on('error', reject);
  });
}

function originOk(req) {
  const origin = req.headers.origin;
  if (!origin) return true; // curl / same-origin fetch without Origin
  return /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin);
}

function serveStatic(req, res, pathname) {
  let rel = pathname === '/' ? '/index.html' : pathname;
  const file = path.normalize(path.join(WEB_DIST, rel));
  if (file !== WEB_DIST && !file.startsWith(WEB_DIST + path.sep)) { res.writeHead(403); res.end(); return; }
  fs.readFile(file, (err, buf) => {
    if (err) {
      if (!path.extname(rel)) {
        // SPA fallback
        fs.readFile(path.join(WEB_DIST, 'index.html'), (e2, b2) => {
          if (e2) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('看板尚未构建：请运行 npm run build:web'); }
          else { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(b2); }
        });
      } else {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('not found');
      }
      return;
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': rel.startsWith('/assets/') ? 'public, max-age=3600' : 'no-store',
    });
    res.end(buf);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://127.0.0.1');
    let pathname;
    try { pathname = decodeURIComponent(u.pathname); } catch { return json(res, 400, { error: 'bad path encoding' }); }

    if (req.method === 'GET' && pathname === '/api/state') return json(res, 200, snapshot());
    if (req.method === 'GET' && pathname === '/api/health') {
      // light liveness probe for the launcher — never serializes the channel store
      return json(res, 200, {
        ok: true,
        pid: process.pid,
        uptimeSec: Math.round(process.uptime()),
        rssMB: Math.round(process.memoryUsage().rss / 1048576),
        engine: { running: engine.running, phase: engine.phase, lastError: engine.lastError || null },
        browser: browserManager.info,
      });
    }
    if (req.method === 'GET' && pathname === '/api/logs') {
      const limit = Math.min(2000, Number(u.searchParams.get('limit')) || 300);
      const lines = [];
      for (const l of logger.tail(limit)) {
        try { lines.push(JSON.parse(l)); } catch { /* skip truncated line */ }
      }
      return json(res, 200, { lines });
    }
    if (req.method === 'GET' && pathname === '/api/export') {
      const html = renderSnapshot(store.list());
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Disposition': `attachment; filename="golden-fleece-snapshot.html"`,
      });
      return res.end(html);
    }
    if (req.method === 'GET' && pathname === '/api/archive') {
      // archived = channels dropped by TTL / hard cap; the drawer shows the newest 300
      const dir = path.join(DATA_DIR, 'archive');
      let items = [];
      try {
        const files = fs.readdirSync(dir).filter((f) => /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(f)).sort();
        for (const f of files) {
          for (const line of fs.readFileSync(path.join(dir, f), 'utf8').split('\n')) {
            if (!line.trim()) continue;
            try { items.push(JSON.parse(line)); } catch { /* skip torn line */ }
          }
        }
      } catch { /* no archive yet */ }
      const total = items.length;
      items = items.slice(-300).reverse().map((ch) => ({
        url: ch.url || ch.canonicalUrl || '',
        host: ch.host || '',
        path: ch.path || '',
        summary: String(ch.summary || '').slice(0, 200),
        firstSeenAt: ch.firstSeenAt || '',
      }));
      return json(res, 200, { total, items });
    }
    if (req.method === 'GET' && pathname === '/api/events') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      });
      res.write('retry: 2000\n\n');
      res.write(`event: state\ndata: ${JSON.stringify(snapshot())}\n\n`);
      sseClients.add(res);
      res.on('error', () => sseClients.delete(res));
      const ka = setInterval(() => { try { res.write(': ka\n\n'); } catch { /* closed */ } }, 20000);
      req.on('close', () => { clearInterval(ka); sseClients.delete(res); });
      return;
    }

    if (req.method === 'POST' && pathname.startsWith('/api/')) {
      if (!originOk(req)) return json(res, 403, { error: 'origin not allowed' });
      const body = await readBody(req);

      if (pathname === '/api/control') {
        const action = body.action;
        if (action === 'start') engine.start();
        else if (action === 'stop') engine.stop();
        else if (action === 'show') await engine.showLogin();
        else if (action === 'logout') await engine.logout();
        else if (action === 'export') {
          const dir = path.join(DATA_DIR, 'export');
          fs.mkdirSync(dir, { recursive: true });
          const f = path.join(dir, `golden-fleece-snapshot-${new Date().toISOString().slice(0, 10)}.html`);
          fs.writeFileSync(f, renderSnapshot(store.list()));
          logger.info('export', '快照已导出', { file: f });
          return json(res, 200, { ok: true, file: f });
        } else if (action === 'shutdown') {
          json(res, 200, { ok: true, bye: true });
          setTimeout(() => shutdown('api'), 200);
          return;
        } else return json(res, 400, { error: 'unknown action' });
        schedulePush();
        return json(res, 200, { ok: true, state: snapshot().engine });
      }

      if (pathname === '/api/read') {
        const ok = store.markRead(body.id, body.read !== false);
        if (!ok) return json(res, 404, { error: 'channel not found' });
        schedulePush();
        return json(res, 200, { ok: true });
      }

      if (pathname === '/api/config') {
        if (Array.isArray(body.keywords)) cfg.keywords = body.keywords.map(String).map((s) => s.trim()).filter(Boolean).slice(0, 100);
        if (Array.isArray(body.interests)) cfg.interests = body.interests.map(String).map((s) => s.trim()).filter(Boolean).slice(0, 200);
        if (body.like && typeof body.like === 'object') {
          if (typeof body.like.enabled === 'boolean') cfg.like.enabled = body.like.enabled;
          if (Number.isFinite(+body.like.minIntervalSec)) cfg.like.minIntervalSec = Math.max(15, Math.min(3600, +body.like.minIntervalSec));
          if (Number.isFinite(+body.like.maxIntervalSec)) cfg.like.maxIntervalSec = Math.max(cfg.like.minIntervalSec, Math.min(7200, +body.like.maxIntervalSec));
          if (Number.isFinite(+body.like.maxPerDay)) cfg.like.maxPerDay = Math.max(0, Math.min(1000, Math.floor(+body.like.maxPerDay)));
        }
        saveConfig(cfg, DATA_DIR);
        logger.info('config', '配置已更新', { keywords: cfg.keywords.length, like: cfg.like });
        schedulePush();
        return json(res, 200, { ok: true, config: snapshot().config });
      }

      return json(res, 404, { error: 'unknown api' });
    }

    if (pathname.startsWith('/api/')) {
      const postOnly = new Set(['/api/control', '/api/read', '/api/config']);
      if ((req.method === 'GET' || req.method === 'HEAD') && postOnly.has(pathname)) {
        res.writeHead(405, { Allow: 'POST', 'Content-Type': 'application/json; charset=utf-8' });
        return res.end(JSON.stringify({ error: 'method not allowed: use POST' }));
      }
      return json(res, 404, { error: 'unknown api' });
    }

    if (req.method === 'GET' || req.method === 'HEAD') return serveStatic(req, res, pathname);
    res.writeHead(405);
    res.end();
  } catch (e) {
    const msg = String(e?.message || e);
    if (msg === 'invalid json') return json(res, 400, { error: 'invalid json' });
    if (msg === 'body too large') return json(res, 413, { error: 'body too large' });
    logger.error('server', 'request failed', { url: req.url, err: msg.slice(0, 200) });
    try { json(res, 500, { error: 'internal error' }); } catch { /* already sent */ }
  }
});

// ---- boot -----------------------------------------------------------------------

const pidFile = path.join(DATA_DIR, 'server.pid');
fs.mkdirSync(DATA_DIR, { recursive: true });

let shuttingDown = false;
async function shutdown(reason) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info('server', 'shutting down', { reason });
  try { engine.stop(); } catch { /* ignore */ }
  try { await browserManager.close(); } catch { /* ignore */ }
  try { store.flush(); } catch { /* ignore */ }
  try { fs.unlinkSync(pidFile); } catch { /* ignore */ }
  setTimeout(() => process.exit(0), 250);
}

process.on('SIGINT', () => shutdown('sigint'));
process.on('SIGTERM', () => shutdown('sigterm'));

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    logger.warn('server', '端口已被占用（可能已有一个金羊毛在运行）', { port: cfg.port });
    process.exit(0);
  }
  logger.error('server', 'listen failed', { err: String(e?.message || e) });
  process.exit(1);
});

server.listen(cfg.port, '127.0.0.1', () => {
  fs.writeFileSync(pidFile, String(process.pid));
  logger.info('server', `看板已就绪 http://127.0.0.1:${cfg.port}`);
  if (cfg.autoStart) engine.start();
  else if (store.state.rounds >= 0) schedulePush();
});

process.on('exit', () => { try { store.flush(); } catch { /* ignore */ } });
