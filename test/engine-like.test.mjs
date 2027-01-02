import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Store } from '../server/lib/store.mjs';
import { Engine } from '../server/engine/loop.mjs';
import { DEFAULT_CONFIG } from '../server/lib/config.mjs';
import { todayStr } from '../server/lib/util.mjs';

function makeEngine(likeOverrides = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gf-engine-'));
  const cfg = { ...DEFAULT_CONFIG, like: { ...DEFAULT_CONFIG.like, quietHours: [], ...likeOverrides } };
  const store = new Store(dir, cfg, null);
  const engine = new Engine({ store, logger: null, config: cfg, browserManager: null, onChange: null });
  return { dir, cfg, store, engine };
}

function fakeLikePage() {
  const btn = { click: async () => {} };
  return {
    goto: async () => {},
    reload: async () => {},
    waitForSelector: async () => btn,
    $: async (sel) => (sel.includes('unlike') ? null : btn),
  };
}

const tw = (id, url) => ({
  id,
  handle: 'h', name: 'H',
  text: `免费 API 额度 领取 ${url}`,
  createdAt: '', tweetUrl: `https://x.com/h/status/${id}`,
  urls: [{ expandedUrl: url }],
  favorited: false,
  metrics: {},
});

test('ingest: a new deal channel enqueues exactly one like candidate per tweet', () => {
  const { dir, engine, store } = makeEngine();
  engine.running = true;
  engine._ingest([tw('1', 'https://p.example.com/one'), tw('2', 'https://p.example.com/two')], { op: 'HomeTimeline' });
  assert.equal(store.channels.size, 2);
  assert.equal(engine.likeQueue.length, 2);
  assert.ok([...store.channels.values()].every((c) => c.likeState === 'pending'));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('ingest: one tweet makes one channel and queues one like; extra links ride along as alt links', () => {
  const { dir, engine, store } = makeEngine();
  engine.running = true;
  engine._ingest([{
    id: '9', handle: 'h', name: 'H', text: '免费 API 额度 领取 https://a.example.com/1 https://b.example.com/2',
    tweetUrl: 'https://x.com/h/status/9', createdAt: '',
    urls: [{ expandedUrl: 'https://a.example.com/1' }, { expandedUrl: 'https://b.example.com/2' }],
    favorited: false, metrics: {},
  }], { op: 'HomeTimeline' });
  assert.equal(store.channels.size, 1);
  assert.equal(engine.likeQueue.length, 1);
  const ch = [...store.channels.values()][0];
  assert.equal(ch.likeState, 'pending');
  assert.deepEqual(ch.altLinks, ['https://b.example.com/2']);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('ingest: already-favorited tweet never enters the like queue', () => {
  const { dir, engine, store } = makeEngine();
  engine.running = true;
  engine._ingest([{ ...tw('5', 'https://fav.example.com/x'), favorited: true }], { op: 'HomeTimeline' });
  assert.equal(engine.likeQueue.length, 0);
  assert.ok([...store.channels.values()][0].likeState.startsWith('skipped:'));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('like gate: interval, daily cap, already-liked, disabled and stopped', () => {
  const { dir, engine, store, cfg } = makeEngine({ minIntervalSec: 60, maxIntervalSec: 120, maxPerDay: 2 });
  engine.running = true;
  engine._ingest([tw('7', 'https://g.example.com/x')], { op: 'HomeTimeline' });
  const cand = engine.likeQueue[0];

  assert.equal(engine._likeGate(cand), 'ok');

  // interval gate
  store.state.nextLikeAt = Date.now() + 60000;
  assert.equal(engine._likeGate(cand), 'wait');
  store.state.nextLikeAt = 0;

  // daily cap
  const today = todayStr();
  store.state.likes[today] = { count: 2, ids: [] };
  assert.equal(engine._likeGate(cand), 'daily-cap');
  store.state.likes[today] = { count: 0, ids: [] };

  // already liked
  store.state.likes[today] = { count: 0, ids: [cand.tweetId] };
  assert.equal(engine._likeGate(cand), 'already');
  store.state.likes[today] = { count: 0, ids: [] };

  // stopped / disabled
  engine.running = false;
  assert.equal(engine._likeGate(cand), 'stopped');
  engine.running = true;
  cfg.like.enabled = false;
  assert.equal(engine._likeGate(cand), 'disabled');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('_likeStep: daily cap keeps candidates pending in the queue for tomorrow', async () => {
  const { dir, engine, store } = makeEngine({ maxPerDay: 0 });
  engine.running = true;
  engine._ingest([tw('8', 'https://cap.example.com/x')], { op: 'HomeTimeline' });
  assert.equal(engine.likeQueue.length, 1);
  await engine._likeStep(null); // would throw if it ever tried to browse
  assert.equal(engine.likeQueue.length, 1, 'capped candidate must stay queued');
  assert.equal([...store.channels.values()][0].likeState, 'pending');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('_likeStep: a capped queue survives until quota frees up, then likes', async () => {
  const { dir, engine, store } = makeEngine({ maxPerDay: 1 });
  engine.running = true;
  engine._ingest([tw('9', 'https://reset.example.com/x')], { op: 'HomeTimeline' });
  const today = todayStr();
  store.state.likes[today] = { count: 1, ids: ['other'] };
  await engine._likeStep(null);
  assert.equal(engine.likeQueue.length, 1, 'candidate still queued while capped');
  assert.equal([...store.channels.values()][0].likeState, 'pending');
  store.state.likes[today] = { count: 0, ids: [] }; // quota reset on the next day
  await engine._likeStep(fakeLikePage());
  assert.equal(engine.likeQueue.length, 0);
  const ch = [...store.channels.values()][0];
  assert.equal(ch.likeState, 'liked');
  assert.equal(store.likesToday(), 1);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('_rebuildQueue: pending beyond the queue cap is closed out, not left hanging', () => {
  const { dir, engine, store } = makeEngine();
  for (let i = 0; i < 502; i++) {
    store.channels.set(`p${i}`, {
      id: `p${i}`, url: `https://q${i}.example.com/`, canonicalUrl: `https://q${i}.example.com/`,
      host: `q${i}.example.com`, path: '/', summary: 'x', tags: [], score: 3,
      sources: [{ tweetId: `t${i}`, tweetUrl: `https://x.com/h/status/t${i}`, handle: 'h', liked: false }],
      read: false, readAt: null, likeState: 'pending',
      firstSeenAt: new Date(Date.now() + i).toISOString(), lastSeenAt: new Date().toISOString(),
    });
  }
  engine._rebuildQueue();
  assert.equal(engine.likeQueue.length, 500);
  const states = [...store.channels.values()].map((c) => c.likeState);
  assert.equal(states.filter((s) => s === 'pending').length, 500);
  assert.equal(states.filter((s) => s === 'skipped:queue-full').length, 2);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('_likeStep: already-liked candidates roll off even while the daily cap is hit', async () => {
  const { dir, engine, store } = makeEngine({ maxPerDay: 0 });
  engine.running = true;
  engine._ingest([tw('10', 'https://dup.example.com/x')], { op: 'HomeTimeline' });
  const ch = [...store.channels.values()][0];
  ch.likeState = 'liked';
  await engine._likeStep(null);
  assert.equal(engine.likeQueue.length, 0);
  assert.equal(ch.likeState, 'skipped:already');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('_likeStep: a failed like is retried from the queue tail before being given up', async () => {
  const { dir, engine, store } = makeEngine({ maxPerDay: 150 });
  engine.running = true;
  engine._ingest([tw('11', 'https://retry.example.com/x')], { op: 'HomeTimeline' });
  const noopPage = { goto: async () => {}, reload: async () => {}, waitForSelector: async () => {}, $: async () => null };
  await engine._likeStep(noopPage);
  assert.equal(engine.likeQueue.length, 1, 'first failure keeps the candidate queued');
  assert.equal(engine.likeQueue[0].attempts, 1);
  assert.equal([...store.channels.values()][0].likeState, 'pending');
  store.state.nextLikeAt = 0;
  await engine._likeStep(noopPage);
  assert.equal(engine.likeQueue[0].attempts, 2);
  store.state.nextLikeAt = 0;
  await engine._likeStep(noopPage);
  assert.equal(engine.likeQueue.length, 0, 'third failure gives up');
  assert.equal([...store.channels.values()][0].likeState, 'skipped:failed');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('_likeGate/_likeStep: night quiet hours park the queue without consuming it', async () => {
  const { dir, engine, store, cfg } = makeEngine({ maxPerDay: 150 });
  engine.running = true;
  engine._ingest([tw('13', 'https://quiet.example.com/x')], { op: 'HomeTimeline' });
  const cand = engine.likeQueue[0];
  const hr = new Date().getHours();
  cfg.like.quietHours = [hr, hr + 1];
  assert.equal(engine._likeGate(cand), 'quiet');
  await engine._likeStep(null);
  assert.equal(engine.likeQueue.length, 1, 'quiet hours must not consume the queue');
  assert.equal([...store.channels.values()][0].likeState, 'pending');
  cfg.like.quietHours = [hr + 1, hr + 2];
  assert.equal(engine._likeGate(cand), 'ok');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('_likeStep: a successful like refills the queue with the oldest queue-full channel', async () => {
  const { dir, engine, store } = makeEngine({ maxPerDay: 150 });
  engine.running = true;
  engine._ingest([tw('21', 'https://head.example.com/x')], { op: 'HomeTimeline' });
  assert.equal(engine.likeQueue.length, 1);
  store.channels.set('sf1', {
    id: 'sf1', url: 'https://full.example.com/x', canonicalUrl: 'https://full.example.com/x',
    host: 'full.example.com', path: '/x', summary: 'x', tags: [], score: 5,
    sources: [{ tweetId: '22', tweetUrl: 'https://x.com/h/status/22', handle: 'h', liked: false }],
    read: false, readAt: null, likeState: 'skipped:queue-full',
    firstSeenAt: '2027-01-01T00:00:00.000Z', lastSeenAt: new Date().toISOString(),
  });
  await engine._likeStep(fakeLikePage());
  assert.equal(engine.likeQueue.length, 1, 'the freed slot goes to the queue-full channel');
  assert.equal(engine.likeQueue[0].channelId, 'sf1');
  assert.equal(store.channels.get('sf1').likeState, 'pending');
  assert.equal([...store.channels.values()].find((c) => c.id !== 'sf1').likeState, 'liked');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('_roundGuarded: a hung round rejects with round timeout instead of stalling forever', async () => {
  const { dir, engine } = makeEngine();
  engine.cfg = { ...engine.cfg, roundTimeoutMs: 40 };
  engine._round = () => new Promise(() => {});
  await assert.rejects(() => engine._roundGuarded(), /round timeout/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('_loop: a round timeout resets the browser connection, then the loop keeps going', async () => {
  const { dir, engine } = makeEngine();
  engine.cfg = { ...engine.cfg, roundTimeoutMs: 30 };
  let closed = 0;
  engine.bm = { close: async () => { closed++; engine.running = false; } };
  engine._round = () => new Promise(() => {});
  engine._sleep = async () => {};
  engine.running = true;
  await engine._loop();
  assert.equal(closed, 1);
  assert.ok(engine.lastError.startsWith('round timeout'));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('_loop: three consecutive round failures reset the browser connection', async () => {
  const { dir, engine } = makeEngine();
  let closed = 0;
  engine.bm = { close: async () => { closed++; } };
  let calls = 0;
  engine._round = async () => {
    calls++;
    if (calls >= 4) engine.running = false;
    throw new Error('boom');
  };
  engine._sleep = async () => {};
  engine.running = true;
  await engine._loop();
  assert.equal(calls, 4);
  assert.equal(closed, 1);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('_loop: needLogin sets the phase, keeps polling, and a clean round clears a stale error', async () => {
  const { dir, engine } = makeEngine();
  engine.lastError = 'boom from an earlier round';
  let calls = 0;
  engine._round = async () => {
    calls++;
    if (calls >= 2) engine.running = false;
    return 'needLogin';
  };
  engine._sleep = async () => {};
  engine.running = true;
  await engine._loop();
  assert.equal(calls, 2);
  assert.equal(engine.phase, 'needLogin');
  assert.equal(engine.lastError, null);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('logout: attached mode clears only X/Twitter cookies; managed mode clears the whole profile', async () => {
  const { dir, engine } = makeEngine();
  const calls = [];
  const jar = [
    { name: 'auth_token', domain: '.x.com', path: '/' },
    { name: 'ct0', domain: 'x.com', path: '/' },
    { name: 'sid', domain: '.google.com', path: '/' },
  ];
  engine.bm = { mode: 'attached', ensure: async () => ({}), context: { cookies: async () => jar, clearCookies: async (f) => calls.push(f ?? null) } };
  await engine.logout();
  assert.equal(calls.length, 2);
  assert.ok(calls.every((f) => f && /(^|\.)(x|twitter)\.com$/.test(f.domain)));
  assert.equal(engine.needLogin, true);
  calls.length = 0;
  engine.bm = { mode: 'managed', ensure: async () => ({}), context: { cookies: async () => jar, clearCookies: async (f) => calls.push(f ?? null) } };
  await engine.logout();
  assert.deepEqual(calls, [null]);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('_checkLogin: a failed page probe throws (engine fault); a real logged-out page returns false', async () => {
  const { dir, engine } = makeEngine();
  const errPage = { evaluate: async () => { throw new Error('timeout: evaluate'); }, url: () => 'https://x.com/home' };
  await assert.rejects(() => engine._checkLogin(errPage, false), /login probe failed/);
  const outPage = { evaluate: async () => ({ loggedIn: false, loginForm: true, href: 'https://x.com/i/flow/login' }), url: () => 'https://x.com/i/flow/login' };
  assert.equal(await engine._checkLogin(outPage, false), false);
  const inPage = { evaluate: async () => ({ loggedIn: true, loginForm: false, href: 'https://x.com/home' }), url: () => 'https://x.com/home' };
  assert.equal(await engine._checkLogin(inPage, false), true);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('_doLike: a 429 from x.com becomes a rate-limit signal; a CDN 429 is ignored', async () => {
  const { dir, engine } = makeEngine();
  function mkPage(url) {
    const page = {
      handler: null,
      on(ev, fn) { if (ev === 'response') page.handler = fn; },
      off(ev) { if (ev === 'response') page.handler = null; },
      goto: async () => { page.handler?.({ status: () => 429, url: () => url }); },
      reload: async () => {},
      waitForSelector: async () => { throw new Error('timeout'); },
      evaluate: async () => ({ challenge: false, arkose: false }),
    };
    return page;
  }
  const cdn = mkPage('https://pbs.twimg.com/media/abc.jpg');
  assert.equal(await engine._doLike(cdn, { tweetId: '429a' }), false, 'a CDN 429 is not a risk signal');
  const x = mkPage('https://x.com/i/api/graphql/abc/FavoriteTweet');
  assert.equal(await engine._doLike(x, { tweetId: '429b' }), 'rate-limited');
  assert.equal(x.handler, null, 'the response listener is detached afterwards');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('_doLike: a challenge wall without a like button is a rate-limit signal', async () => {
  const { dir, engine } = makeEngine();
  const page = {
    goto: async () => {},
    reload: async () => {},
    waitForSelector: async () => { throw new Error('timeout'); },
    evaluate: async () => ({ challenge: true, arkose: false }),
  };
  assert.equal(await engine._doLike(page, { tweetId: 'chal' }), 'rate-limited');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('_doLike: a challenge overlay still rate-limits when the like button is present', async () => {
  const { dir, engine } = makeEngine();
  let clicked = 0;
  const btn = { click: async () => { clicked++; } };
  const page = {
    goto: async () => {},
    reload: async () => {},
    waitForSelector: async () => btn,
    evaluate: async () => ({ challenge: true, arkose: false }),
    $: async (sel) => (sel.includes('unlike') ? null : btn),
  };
  assert.equal(await engine._doLike(page, { tweetId: 'chal2' }), 'rate-limited');
  assert.equal(clicked, 0, 'must not click through a challenge wall');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('_likeStep: rate-limited keeps the candidate queued and backs the pipeline off', async () => {
  const { dir, engine, store } = makeEngine({ maxPerDay: 150, rateLimitBackoffMs: 3600000 });
  engine.running = true;
  engine._ingest([tw('31', 'https://rl.example.com/x')], { op: 'HomeTimeline' });
  engine._doLike = async () => 'rate-limited';
  const before = Date.now();
  await engine._likeStep(null);
  assert.equal(engine.likeQueue.length, 1, 'candidate stays queued');
  assert.equal(engine.likeQueue[0].attempts, undefined, 'risk backoff must not burn a retry');
  assert.equal([...store.channels.values()][0].likeState, 'pending');
  assert.ok(store.state.nextLikeAt >= before + 3600000 - 1000, 'nextLikeAt pushed out by the backoff');
  assert.equal(engine._likeGate(engine.likeQueue[0]), 'wait');
  store.state.nextLikeAt = 0;
  engine._doLike = async () => true;
  await engine._likeStep(null);
  assert.equal([...store.channels.values()][0].likeState, 'liked');
  fs.rmSync(dir, { recursive: true, force: true });
});
