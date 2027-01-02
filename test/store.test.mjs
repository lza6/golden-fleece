import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Store } from '../server/lib/store.mjs';
import { DEFAULT_CONFIG } from '../server/lib/config.mjs';
import { canonicalizeUrl, channelIdFromCanonical } from '../server/lib/deals.mjs';

const cfg = { ...DEFAULT_CONFIG, maxChannels: 3 };

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'gf-store-'));
}

function dealTweet(id, url, extra = {}) {
  return {
    id,
    handle: 'hunter',
    name: '猎手',
    text: `免费 API 额度领取 ${url}`,
    createdAt: 'Thu Dec 31 12:00:00 +0000 2026',
    tweetUrl: `https://x.com/hunter/status/${id}`,
    urls: [{ url: 'https://t.co/x', expandedUrl: url, displayUrl: '' }],
    favorited: false,
    metrics: {},
    ...extra,
  };
}

test('ingest: deal tweet creates a channel; noise tweet is rejected', () => {
  const dir = tmpDir();
  const store = new Store(dir, cfg, null);
  const r1 = store.ingestTweet(dealTweet('1', 'https://promo.example.com/deal?utm_source=x'), { via: 'home' });
  assert.equal(r1.status, 'new');
  assert.equal(r1.channels.length, 1);
  assert.equal(r1.createdIds.length, 1);
  assert.equal(r1.channels[0].host, 'promo.example.com');
  assert.equal(r1.channels[0].canonicalUrl, 'https://promo.example.com/deal');

  const noise = { ...dealTweet('2', 'https://photos.example.org/p'), text: '今天天气不错 https://photos.example.org/p' };
  const r2 = store.ingestTweet(noise, { via: 'home' });
  assert.equal(r2.status, 'rejected');
  assert.equal(store.channels.size, 1);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('ingest: same tweet twice is skipped (idempotent)', () => {
  const dir = tmpDir();
  const store = new Store(dir, cfg, null);
  const tw = dealTweet('10', 'https://promo.example.com/a');
  assert.equal(store.ingestTweet(tw).status, 'new');
  assert.equal(store.ingestTweet(tw).status, 'skip');
  assert.equal(store.channels.size, 1);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('dedupe: same URL in two tweets → one channel, two sources', () => {
  const dir = tmpDir();
  const store = new Store(dir, cfg, null);
  store.ingestTweet(dealTweet('20', 'https://promo.example.com/deal'));
  const r = store.ingestTweet(dealTweet('21', 'https://www.promo.example.com/deal/?utm_source=twitter#x'));
  assert.equal(r.status, 'merged');
  assert.equal(store.channels.size, 1);
  const ch = [...store.channels.values()][0];
  assert.equal(ch.sources.length, 2);
  assert.deepEqual(ch.sources.map((s) => s.tweetId).sort(), ['20', '21']);
  assert.equal(ch.id, channelIdFromCanonical(canonicalizeUrl('https://promo.example.com/deal')));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('read state flips and persists across reload', () => {
  const dir = tmpDir();
  let store = new Store(dir, cfg, null);
  store.ingestTweet(dealTweet('30', 'https://promo.example.com/read-test'));
  const ch = [...store.channels.values()][0];
  assert.equal(ch.read, false);
  store.markRead(ch.id, true);
  store.flush();
  store = new Store(dir, cfg, null);
  assert.equal(store.channels.get(ch.id).read, true);
  assert.ok(store.channels.get(ch.id).readAt);
  store.markRead(ch.id, false);
  assert.equal(store.channels.get(ch.id).read, false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('eviction: TTL removes channels unseen for retentionDays, read or not', () => {
  const dir = tmpDir();
  const store = new Store(dir, { ...DEFAULT_CONFIG, retentionDays: 2 }, null);
  store.ingestTweet(dealTweet('60', 'https://old.example.com/deal'));
  const old = [...store.channels.values()][0];
  old.lastSeenAt = new Date(Date.now() - 3 * 86400000).toISOString();
  store.ingestTweet(dealTweet('61', 'https://fresh.example.com/deal'));
  assert.ok(!store.channels.has(old.id), 'stale channel is evicted after TTL');
  assert.equal(store.channels.size, 1);
  assert.equal(fs.readdirSync(path.join(dir, 'archive')).length, 1);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('eviction: 5001 fresh unread channels are all kept, nothing is silently deleted', () => {
  const dir = tmpDir();
  const store = new Store(dir, { ...DEFAULT_CONFIG }, null);
  const now = new Date().toISOString();
  for (let i = 0; i < 5001; i++) {
    store.channels.set(`c${i}`, {
      id: `c${i}`, url: `https://h${i}.example.com/`, canonicalUrl: `https://h${i}.example.com/`,
      host: `h${i}.example.com`, path: '/', summary: 'x', tags: [], score: 3, sources: [],
      read: false, readAt: null, likeState: null, firstSeenAt: now, lastSeenAt: now,
    });
  }
  store.evictIfNeeded();
  assert.equal(store.channels.size, 5001, 'unread channels inside the retention window are never evicted');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('eviction: hard cap still bounds the store, dropping the oldest by lastSeenAt', () => {
  const dir = tmpDir();
  const store = new Store(dir, { ...DEFAULT_CONFIG, maxChannels: 2 }, null);
  store.ingestTweet(dealTweet('40', 'https://a.example.com/one'));
  store.ingestTweet(dealTweet('41', 'https://b.example.com/two'));
  const [first, second] = [...store.channels.values()];
  first.lastSeenAt = new Date(Date.now() - 3000).toISOString();
  second.lastSeenAt = new Date(Date.now() - 2000).toISOString();
  store.markRead(first.id, true);
  // third channel pushes over the cap of 2 → the oldest goes
  store.ingestTweet(dealTweet('42', 'https://c.example.com/three'));
  assert.equal(store.channels.size, 2);
  assert.ok(!store.channels.has(first.id), 'oldest channel is evicted by the hard cap');
  const archived = fs.readdirSync(path.join(dir, 'archive'));
  assert.equal(archived.length, 1);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('ingest: one tweet makes one card; its other links become alt links on it', () => {
  const dir = tmpDir();
  const store = new Store(dir, { ...DEFAULT_CONFIG }, null);
  const tw = dealTweet('70', 'x');
  tw.urls = ['https://t.me/chan', 'https://a.example.com/1', 'https://b.example.com/2', 'https://c.example.com/3', 'https://d.example.com/4']
    .map((u) => ({ url: 'https://t.co/x', expandedUrl: u, displayUrl: '' }));
  const r = store.ingestTweet(tw);
  assert.equal(r.createdIds.length, 1);
  const ch = [...store.channels.values()][0];
  assert.equal(ch.host, 'a.example.com'); // best link wins, aggregator demoted
  assert.equal(ch.altLinks.length, 4);
  assert.ok(ch.altLinks.includes('https://t.me/chan'));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('migration: an old tweet fan-out collapses to one card with alt links', () => {
  const dir = tmpDir();
  const store = new Store(dir, { ...DEFAULT_CONFIG }, null);
  const now = new Date().toISOString();
  const mk = (i, host) => {
    const canonical = `https://${host}/p${i}`;
    return {
      id: channelIdFromCanonical(canonical), url: canonical, canonicalUrl: canonical, host, path: `/p${i}`,
      summary: 'x', tags: [], score: 3,
      sources: [{ tweetId: 'tt1', tweetUrl: 'https://x.com/h/status/tt1', handle: 'h', liked: false, seenAt: now }],
      read: false, readAt: null, likeState: null,
      firstSeenAt: new Date(Date.now() + i).toISOString(), lastSeenAt: now,
    };
  };
  for (const c of [mk(0, 'a.example.com'), mk(1, 't.me'), mk(2, 'b.example.com'), mk(3, 'c.example.com'), mk(4, 'd.example.com')]) {
    store.channels.set(c.id, c);
  }
  store.flush();
  const re = new Store(dir, { ...DEFAULT_CONFIG }, null);
  assert.equal(re.channels.size, 1);
  const kept = [...re.channels.values()][0];
  assert.equal(kept.host, 'a.example.com');
  assert.equal(kept.altLinks.length, 4);
  assert.ok(kept.altLinks.includes('https://t.me/p1'));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('saveSoon: whole-store rewrites throttle harder once the store is large', () => {
  const dir = tmpDir();
  const store = new Store(dir, { ...DEFAULT_CONFIG }, null);
  assert.equal(store._saveDelay(), 2500);
  const now = new Date().toISOString();
  for (let i = 0; i < 2001; i++) {
    store.channels.set(`x${i}`, { id: `x${i}`, host: `h${i}.example.com`, firstSeenAt: now, lastSeenAt: now, sources: [], tags: [], read: false });
  }
  assert.equal(store._saveDelay(), 15000);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('score gate: one weak word is not a deal; a strong word alone is; weak+interest must reach 5 (interest capped at 2)', () => {
  const dir = tmpDir();
  const store = new Store(dir, { ...DEFAULT_CONFIG }, null);
  const weakOnly = { ...dealTweet('80', 'https://noise.example.com/x'), text: '大学生 开源机械臂 免费 3D 模型 https://noise.example.com/x' };
  assert.equal(store.ingestTweet(weakOnly).status, 'rejected');
  const strong = { ...dealTweet('81', 'https://strong.example.com/x'), text: '白嫖 https://strong.example.com/x' };
  assert.equal(store.ingestTweet(strong).status, 'new');
  const summed = { ...dealTweet('82', 'https://summed.example.com/x'), text: '免费 API 额度 token 优惠 学生 云 server https://summed.example.com/x' };
  assert.equal(store.ingestTweet(summed).status, 'new');
  // one weak word + a pile of interest words no longer passes (capped at 2 interest hits)
  const mirror = { ...dealTweet('83', 'https://mirror.example.com/x'), text: '免费 API token claude gpt vps 云 server deepseek llm gpu https://mirror.example.com/x' };
  assert.equal(store.ingestTweet(mirror).status, 'rejected');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('migration: scores are recomputed with the current formula on load', () => {
  const dir = tmpDir();
  let store = new Store(dir, { ...DEFAULT_CONFIG }, null);
  store.ingestTweet({ ...dealTweet('90', 'https://rescore.example.com/x'), text: '白嫖 免费 API 领取 https://rescore.example.com/x' });
  const ch = [...store.channels.values()][0];
  ch.score = 99; // stale score from an older formula
  store.flush();
  store = new Store(dir, { ...DEFAULT_CONFIG }, null);
  assert.equal(store.channels.get(ch.id).score, 6); // 白嫖2 + 免费1 + 领取2 + api1
  fs.rmSync(dir, { recursive: true, force: true });
});

test('like ledger: records once per tweet and enforces daily count', () => {
  const dir = tmpDir();
  const store = new Store(dir, cfg, null);
  store.ingestTweet(dealTweet('50', 'https://d.example.com/five'));
  const ch = [...store.channels.values()][0];
  store.recordLike({ tweetId: '50', ok: true, channelId: ch.id });
  store.recordLike({ tweetId: '50', ok: true, channelId: ch.id }); // duplicate ignored
  assert.equal(store.likesToday(), 1);
  assert.equal(ch.likeState, 'liked');
  assert.ok(store.state.nextLikeAt > store.state.lastLikeAt);
  // failed like must not consume quota
  store.recordLike({ tweetId: '51', ok: false, channelId: 'nope' });
  assert.equal(store.likesToday(), 1);
  fs.rmSync(dir, { recursive: true, force: true });
});
