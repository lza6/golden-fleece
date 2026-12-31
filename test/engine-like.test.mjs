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

test('_likeStep: skipped candidates roll off and never stay in the queue', async () => {
  const { dir, engine, store } = makeEngine({ maxPerDay: 0 });
  engine.running = true;
  engine._ingest([tw('8', 'https://cap.example.com/x')], { op: 'HomeTimeline' });
  assert.equal(engine.likeQueue.length, 1);
  await engine._likeStep(null); // would throw if it ever tried to browse
  assert.equal(engine.likeQueue.length, 0);
  const ch = [...store.channels.values()][0];
  assert.equal(ch.likeState, 'skipped:daily-cap');
  fs.rmSync(dir, { recursive: true, force: true });
});
