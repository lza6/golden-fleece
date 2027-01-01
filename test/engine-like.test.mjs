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
  const cfg = { ...DEFAULT_CONFIG, like: { ...DEFAULT_CONFIG.like, ...likeOverrides } };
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

test('ingest: one tweet with two new links queues one like, second channel marked skipped', () => {
  const { dir, engine, store } = makeEngine();
  engine.running = true;
  engine._ingest([{
    id: '9', handle: 'h', name: 'H', text: '免费 API 额度 https://a.example.com/1 https://b.example.com/2',
    tweetUrl: 'https://x.com/h/status/9', createdAt: '',
    urls: [{ expandedUrl: 'https://a.example.com/1' }, { expandedUrl: 'https://b.example.com/2' }],
    favorited: false, metrics: {},
  }], { op: 'HomeTimeline' });
  assert.equal(store.channels.size, 2);
  assert.equal(engine.likeQueue.length, 1);
  const states = [...store.channels.values()].map((c) => c.likeState).sort();
  assert.deepEqual(states, ['pending', 'skipped:same-tweet']);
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
