import { sleep, rand, todayStr } from '../lib/util.mjs';
import { attachCapture } from './capture.mjs';
import { countChromeProcesses } from './browser.mjs';

const HOME = 'https://x.com/home';
const LIKE_QUEUE_MAX = 500;

// Playwright calls like mouse.wheel()/evaluate() carry no timeout and can wait forever
function withTimeout(p, ms, label) {
  let timer;
  const boom = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timeout: ${label}`)), ms);
  });
  return Promise.race([p, boom]).finally(() => clearTimeout(timer));
}

export class Engine {
  constructor({ store, logger, config, browserManager, onChange }) {
    this.store = store;
    this.log = logger;
    this.cfg = config;
    this.bm = browserManager;
    this.onChange = onChange;
    this.running = false;
    this.needLogin = false;
    this.phase = 'idle';
    this.currentKeyword = null;
    this.lastError = null;
    this.likeQueue = [];
    this._loopPromise = null;
    this._lastLoginWarn = 0;
    this.account = store.state.account || null;
  }

  changed() { try { this.onChange?.(); } catch { /* listener error */ } }

  // Rebuild the like queue from channels left 'pending' by an earlier run.
  _rebuildQueue() {
    if (this.likeQueue.length) return;
    const pending = [...this.store.channels.values()]
      .filter((c) => c.likeState === 'pending')
      .sort((a, b) => new Date(a.firstSeenAt) - new Date(b.firstSeenAt));
    for (const ch of pending) {
      const src = ch.sources?.[0];
      if (this.likeQueue.length >= LIKE_QUEUE_MAX || !src) {
        // surplus pending would otherwise linger forever with no queue slot
        this.store.setLikeState(ch.id, src?.tweetId, 'skipped:queue-full');
        continue;
      }
      this.likeQueue.push({ tweetId: src.tweetId, tweetUrl: src.tweetUrl, handle: src.handle, channelId: ch.id, host: ch.host, queuedAt: Date.now() });
    }
    if (this.likeQueue.length) this.log?.info('like', '从 pending 恢复点赞队列', { count: this.likeQueue.length });
  }

  // a like frees one queue slot: pull the oldest queue-full channel back in,
  // so every new channel gets its turn instead of being dropped forever
  _refillQueue() {
    if (this.likeQueue.length >= LIKE_QUEUE_MAX) return;
    let oldest = null;
    for (const ch of this.store.channels.values()) {
      if (ch.likeState !== 'skipped:queue-full') continue;
      if (!oldest || String(ch.firstSeenAt) < String(oldest.firstSeenAt)) oldest = ch;
    }
    if (!oldest) return;
    const src = oldest.sources?.[0];
    if (!src) return;
    this.store.setLikeState(oldest.id, src.tweetId, 'pending');
    this.likeQueue.push({ tweetId: src.tweetId, tweetUrl: src.tweetUrl, handle: src.handle, channelId: oldest.id, host: oldest.host, queuedAt: Date.now() });
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.log?.info('engine', '采集启动');
    this._rebuildQueue();
    if (!this._loopPromise) {
      this._loopPromise = this._loop()
        .catch((e) => this.log?.error('engine', 'loop crashed', { err: String(e?.message || e).slice(0, 200) }))
        .finally(() => {
          this._loopPromise = null;
          this.phase = 'idle';
          this.log?.info('engine', '采集循环退出');
          this.changed();
        });
    }
    this.changed();
  }

  stop() {
    if (!this.running) return;
    this.running = false;
    this.log?.info('engine', '收到停止请求');
    this.changed();
  }

  async _sleep(ms) {
    const end = Date.now() + ms;
    while (Date.now() < end && this.running) {
      await sleep(Math.min(500, Math.max(1, end - Date.now())));
    }
  }

  async _loop() {
    while (this.running) {
      try {
        const r = await this._roundGuarded();
        this._failCount = 0;
        if (this.lastError) {
          this.lastError = null; // a clean round clears the stale error banner
          this.changed();
        }
        if (r === 'needLogin') {
          this.phase = 'needLogin';
          this.changed();
          await this._sleep(8000);
          continue;
        }
      } catch (e) {
        this.lastError = String(e?.message || e).slice(0, 300);
        this._failCount = (this._failCount || 0) + 1;
        this.log?.error('engine', 'round failed', { err: this.lastError, fails: this._failCount });
        if (this.lastError.startsWith('round timeout') || this._failCount >= 3) {
          // hung or repeatedly failing browser connection: drop it so ensure() starts clean
          this._failCount = 0;
          this.log?.warn('engine', '重置浏览器连接', { why: this.lastError.startsWith('round timeout') ? 'round-timeout' : 'consecutive-failures' });
          try { await this.bm?.close?.(); } catch { /* reset is best effort */ }
        }
        this.changed();
        await this._sleep(15000);
        continue;
      }
      await this._sleep((this.cfg.roundGapSec ?? 30) * 1000);
    }
  }

  // A round stuck on an await that never settles must not freeze the 7x24 loop.
  async _roundGuarded() {
    const ms = this.cfg.roundTimeoutMs ?? 10 * 60 * 1000;
    let timer;
    const guard = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('round timeout')), ms);
    });
    try {
      return await Promise.race([this._round(), guard]);
    } finally {
      clearTimeout(timer);
    }
  }

  // ---- page / login -----------------------------------------------------------

  async _readLoginDom(page) {
    try {
      return await withTimeout(
        page.evaluate(() => ({
          loggedIn: !!document.querySelector('[data-testid="SideNav_AccountSwitcher_Button"]'),
          loginForm:
            !!document.querySelector('input[autocomplete="username"]') ||
            /\/i\/flow\/login|\/login|\/i\/flow\/signup|\/account\/access/.test(location.pathname),
          href: location.href,
        })),
        20000,
        'evaluate'
      );
    } catch (e) {
      let href = '';
      try { href = page.url(); } catch { /* page may be closed */ }
      return { error: String(e?.message || e).slice(0, 120), loggedIn: false, loginForm: false, href };
    }
  }

  async _checkLogin(page, allowNav) {
    let d = await this._readLoginDom(page);
    if (d.loggedIn) return true;
    // a probe that could not run is an engine problem, not a logged-out state
    if (d.error) throw new Error(`login probe failed: ${d.error}`);
    const onX = /^https:\/\/(x|twitter|mobile\.x)\.com\//.test(page.url());
    if (allowNav && !onX) {
      await page
        .goto(HOME, { waitUntil: 'domcontentloaded', timeout: 60000 })
        .catch((e) => this.log?.warn('auth', 'goto home failed', { err: String(e?.message || e).slice(0, 120) }));
      await sleep(rand(4500, 6500));
      d = await this._readLoginDom(page);
      if (d.loggedIn) return true;
    }
    if (Date.now() - this._lastLoginWarn > 60000) {
      this._lastLoginWarn = Date.now();
      this.log?.warn('auth', '未登录 — 请在弹出的 Chrome 窗口登录 X（看板顶部有按钮）', { href: d.href });
    }
    return false;
  }

  async showLogin() {
    const { page } = await this.bm.ensure();
    await this.bm.showWindow();
    const u = page.url();
    if (!/\/i\/flow\/login|\/login/.test(u)) {
      await page.goto('https://x.com/i/flow/login', { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
    }
    this.log?.info('auth', '登录窗口已弹出');
    this.changed();
  }

  // Reads the logged-in account card (avatar / display name / @handle / uid) from the sidebar.
  async _readAccount(page) {
    try {
      const acc = await page.evaluate(() => {
        const btn = document.querySelector('[data-testid="SideNav_AccountSwitcher_Button"]');
        if (!btn) return null;
        const img = btn.querySelector('img');
        const container = btn.querySelector('[data-testid^="UserAvatar-Container-"]');
        const uid = container ? container.getAttribute('data-testid').replace('UserAvatar-Container-', '') : '';
        const text = (btn.innerText || '').replace(/\u00a0/g, ' ').trim();
        const lines = text.split(/\n+/).map((s) => s.trim()).filter(Boolean);
        const handle = (text.match(/@[A-Za-z0-9_]{1,15}/) || [''])[0];
        let name = '';
        for (const l of lines) {
          if (l === handle || l.startsWith('@')) continue;
          name = l;
          break;
        }
        return { name, handle, userId: uid, avatar: img ? img.src : '' };
      });
      if (acc && (acc.handle || acc.name)) {
        const prev = this.account;
        this.account = acc;
        this.store.state.account = { ...acc, capturedAt: new Date().toISOString() };
        if (!prev || prev.handle !== acc.handle || prev.avatar !== acc.avatar) {
          this.log?.info('auth', '账号已识别', { name: acc.name, handle: acc.handle, uid: acc.userId });
          this.changed();
        }
        return acc;
      }
    } catch { /* DOM may be mid-navigation */ }
    return null;
  }

  async logout() {
    try {
      await this.bm.ensure();
      if (this.bm.mode === 'attached') {
        // attached to the user's own Chrome: clear only X cookies, never the whole jar
        const jar = await this.bm.context.cookies();
        const xc = jar.filter((c) => /(^|\.)(x|twitter)\.com$/i.test(c.domain || ''));
        for (const c of xc) await this.bm.context.clearCookies({ name: c.name, domain: c.domain, path: c.path });
        this.log?.info('auth', '已退出 X 登录（仅清除 X/Twitter Cookie）', { cleared: xc.length });
      } else {
        await this.bm.context.clearCookies();
        this.log?.info('auth', '已退出 X 登录（清除本机托管配置的 Cookie）');
      }
      this.account = null;
      this.store.state.account = null;
      this.needLogin = true;
      this.changed();
    } catch (e) {
      this.log?.warn('auth', 'logout failed', { err: String(e?.message || e).slice(0, 160) });
    }
  }

  // ---- round ------------------------------------------------------------------

  async _round() {
    let { page } = await this.bm.ensure();
    // long-lived pages drift (renderer memory, SPA state): recycle by age, then re-wire below
    const recycled = await this.bm.recycleIfOld?.(this.cfg.pageMaxAgeMs ?? 6 * 60 * 60 * 1000);
    if (recycled) page = recycled;
    // attach to whatever page ensure() returned — a WeakSet inside dedupes per page,
    // so a replaced (closed/crashed) page gets its listener wired again on the next round
    const fresh = attachCapture(page, (tw, meta) => this._ingest(tw, meta), this.log);
    if (fresh) this.log?.info('capture', '已挂载 GraphQL 响应监听');
    countChromeProcesses().then((n) => { this.bm.info.chromeProcesses = n; }).catch(() => {});

    const loggedIn = await this._checkLogin(page, true);
    if (!loggedIn) {
      this.needLogin = true;
      return 'needLogin';
    }
    this.needLogin = false;
    await this._readAccount(page);

    const before = { ...this.store.state.stats };
    this.phase = 'feed';
    this.currentKeyword = null;
    this.changed();

    if (!/^https:\/\/x\.com\/home/.test(page.url())) {
      await page
        .goto(HOME, { waitUntil: 'domcontentloaded', timeout: 60000 })
        .catch((e) => this.log?.warn('engine', 'goto home failed', { err: String(e?.message || e).slice(0, 120) }));
    }
    await sleep(rand(3500, 5500));

    for (let i = 0; i < (this.cfg.scrollsPerRound ?? 22); i++) {
      if (!this.running) return;
      await withTimeout(
        page.mouse.move(420 + Math.floor(Math.random() * 180), 380 + Math.floor(Math.random() * 120)),
        15000,
        'mouse move'
      ).catch(() => {});
      await withTimeout(page.mouse.wheel(0, 2000 + Math.floor(Math.random() * 900)), 20000, 'wheel');
      await sleep(rand(2000, 4200));
      if (i % 8 === 7) {
        const ok = await this._checkLogin(page, false);
        if (!ok) { this.needLogin = true; return 'needLogin'; }
      }
    }
    await this._likeStep(page);
    if (!this.running) return;

    // keyword rotation
    const kws = this.cfg.keywords || [];
    for (let n = 0; n < (this.cfg.searchKeywordsPerRound ?? 2) && kws.length; n++) {
      if (!this.running) return;
      const kw = kws[this.store.nextKeywordIdx(kws.length)];
      const f = n % 2 === 0 ? 'live' : 'top';
      this.phase = 'search';
      this.currentKeyword = kw;
      this.changed();
      this.log?.info('search', '关键词搜索', { kw, f });
      await page
        .goto(`https://x.com/search?q=${encodeURIComponent(kw)}&src=typed_query&f=${f}`, { waitUntil: 'domcontentloaded', timeout: 60000 })
        .catch((e) => this.log?.warn('search', 'goto search failed', { err: String(e?.message || e).slice(0, 120) }));
      await sleep(rand(4000, 6000));
      const ok = await this._checkLogin(page, false);
      if (!ok) { this.needLogin = true; return 'needLogin'; }
      for (let i = 0; i < 3; i++) {
        if (!this.running) return;
        await withTimeout(page.mouse.wheel(0, 2000), 20000, 'wheel');
        await sleep(rand(1800, 3200));
      }
      await this._likeStep(page);
    }

    this.store.bumpRounds();
    const after = this.store.state.stats;
    this.log?.info('engine', 'round done', {
      tweets: after.tweetsScanned - before.tweetsScanned,
      deals: after.dealsFound - before.dealsFound,
      rejected: after.rejected - before.rejected,
      channels: this.store.channels.size,
      likeQueue: this.likeQueue.length,
      likesToday: this.store.likesToday(),
    });
    this.phase = 'idle';
    this.changed();
  }

  // ---- ingestion --------------------------------------------------------------

  _ingest(tweets, meta) {
    const via = meta.op === 'SearchTimeline' ? `search:${this.currentKeyword || ''}` : meta.op.startsWith('Home') ? 'home' : meta.op;
    let created = 0;
    for (const tw of tweets) {
      const r = this.store.ingestTweet(tw, { via });
      if (r.status === 'new' && r.createdIds?.length) {
        created += r.createdIds.length;
        let queued = false;
        for (const id of r.createdIds) {
          const ch = this.store.channels.get(id);
          if (!ch || ch.likeState != null) continue;
          if (tw.favorited) { ch.likeState = 'skipped:already-liked-on-x'; continue; }
          if (!this.cfg.like?.enabled) continue;
          if (queued) { ch.likeState = 'skipped:same-tweet'; continue; }
          if (this.likeQueue.length >= LIKE_QUEUE_MAX) { ch.likeState = 'skipped:queue-full'; continue; }
          ch.likeState = 'pending';
          this.likeQueue.push({ tweetId: tw.id, tweetUrl: tw.tweetUrl, handle: tw.handle, channelId: ch.id, host: ch.host, queuedAt: Date.now() });
          queued = true;
          this.log?.info('like', '新渠道入点赞队列', { id: tw.id, host: ch.host });
        }
      }
    }
    if (created) this.changed();
  }

  // ---- likes ------------------------------------------------------------------

  _likeGate(cand) {
    const like = this.cfg.like || {};
    if (!like.enabled) return 'disabled';
    if (!this.running) return 'stopped';
    const day = this.store.state.likes[todayStr()];
    if ((day?.ids || []).includes(cand.tweetId)) return 'already';
    const ch = this.store.channels.get(cand.channelId);
    if (ch && (ch.likeState === 'liked' || ch.sources?.some((s) => s.tweetId === cand.tweetId && s.liked))) return 'already';
    if ((day?.count || 0) >= (like.maxPerDay ?? 150)) return 'daily-cap';
    // night quiet hours (local): no likes in the window, candidates stay queued
    const qh = like.quietHours;
    if (Array.isArray(qh) && qh.length === 2 && qh[0] <= qh[1]) {
      const hr = new Date().getHours();
      if (hr >= qh[0] && hr < qh[1]) return 'quiet';
    }
    if (Date.now() < (this.store.state.nextLikeAt || 0)) return 'wait';
    return 'ok';
  }

  async _likeStep(page) {
    const like = this.cfg.like || {};
    if (!like.enabled) return;
    while (this.likeQueue.length && this.running) {
      const cand = this.likeQueue[0];
      const gate = this._likeGate(cand);
      // temporary gates: keep the candidate queued instead of burning it
      if (gate === 'wait' || gate === 'daily-cap' || gate === 'quiet') return;
      if (gate !== 'ok') {
        this.likeQueue.shift();
        this.store.setLikeState(cand.channelId, cand.tweetId, `skipped:${gate}`);
        this.log?.info('like', '跳过点赞候选', { id: cand.tweetId, why: gate });
        this.changed();
        continue;
      }
      this.likeQueue.shift();
      this.phase = 'like';
      this.changed();
      const res = await this._doLike(page, cand);
      if (res === 'rate-limited') {
        // risk control signal: back the whole like pipeline off, keep the candidate queued un-burned
        const backoffMs = like.rateLimitBackoffMs ?? 2 * 60 * 60 * 1000;
        this.store.state.nextLikeAt = Date.now() + backoffMs;
        this.likeQueue.push(cand);
        this.log?.warn('like', '疑似风控信号，点赞长退避', { id: cand.tweetId, backoffMin: Math.round(backoffMs / 60000) });
        this.store.saveSoon();
        this.changed();
        this.phase = 'idle';
        return;
      }
      if (res === false) {
        // a failed attempt must not burn the 60–150s pacing window: short cooldown only
        this.store.state.nextLikeAt = Date.now() + 15000;
        cand.attempts = (cand.attempts || 0) + 1;
        if (cand.attempts < 3) {
          // slow loads get retried from the tail instead of being dropped on first failure
          this.likeQueue.push(cand);
          this.log?.warn('like', '点赞失败，稍后重试', { id: cand.tweetId, host: cand.host, attempts: cand.attempts });
        } else {
          this.store.setLikeState(cand.channelId, cand.tweetId, 'skipped:failed');
          this.log?.warn('like', '点赞失败', { id: cand.tweetId, host: cand.host, attempts: cand.attempts });
        }
        this.store.saveSoon();
        this.changed();
        this.phase = 'idle';
        continue;
      }
      this.store.recordLike({ tweetId: cand.tweetId, ok: res, channelId: cand.channelId });
      this.log?.info('like', res === 'already' ? '该帖此前已赞' : '已点赞', { id: cand.tweetId, host: cand.host });
      this._refillQueue();
      this.changed();
      this.phase = 'idle';
      return; // next like only after the interval, checked on the next step
    }
  }

  async _doLike(page, cand) {
    const url = `https://x.com/i/status/${cand.tweetId}`;
    let saw429 = false;
    const onResponse = (res) => {
      try {
        if (res.status() !== 429) return;
        // only X's own responses count — a 429 on a media CDN is not a risk signal
        if (/^https?:\/\/([^/]+\.)?(x|twitter)\.com\//.test(res.url())) saw429 = true;
      } catch { /* ignore */ }
    };
    page.on?.('response', onResponse);
    const waitActionable = (ms) =>
      page
        .waitForSelector('[data-testid="like"], [data-testid="unlike"]', { timeout: ms })
        .then(() => true)
        .catch(() => false);
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
      let ready = await waitActionable(12000);
      if (!ready) {
        // slow render or soft-failed load: one reload before giving up
        await page.reload({ waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
        ready = await waitActionable(8000);
      }
      // a 429 or a challenge wall means pushing further only deepens the risk control
      if (saw429 || (await this._riskWall(page))) {
        this.log?.warn('like', '点赞遇风控信号', { id: cand.tweetId, http429: saw429 });
        return 'rate-limited';
      }
      if (!ready) {
        this.log?.warn('like', '未找到点赞按钮', { id: cand.tweetId });
        return false;
      }
      if (await withTimeout(page.$('[data-testid="unlike"]'), 15000, 'query unlike')) return 'already';
      const btn = await withTimeout(page.$('[data-testid="like"]'), 15000, 'query like');
      if (!btn) return false;
      await btn.click({ timeout: 5000 });
      await page.waitForSelector('[data-testid="unlike"]', { timeout: 8000 });
      return true;
    } catch (e) {
      if (saw429) return 'rate-limited';
      this.log?.warn('like', '点赞动作异常', { id: cand.tweetId, err: String(e?.message || e).slice(0, 140) });
      return false;
    } finally {
      page.off?.('response', onResponse);
    }
  }

  // verification wall in the DOM: account/access challenge or an Arkose iframe
  async _riskWall(page) {
    try {
      const r = await withTimeout(
        page.evaluate(() => ({
          challenge: location.pathname.includes('/account/access'),
          arkose: !!document.querySelector('iframe[src*="arkose"], iframe#arkose-iframe, iframe[title*="challenge" i]'),
        })),
        15000,
        'risk probe'
      );
      return !!(r && (r.challenge || r.arkose));
    } catch {
      return false;
    }
  }
}
