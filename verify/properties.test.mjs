// verify/properties.test.mjs — sampled property checks for the three
// must-not-break blocks. One command runs them all:
//   node --test verify/properties.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { canonicalizeUrl, channelIdFromCanonical, externalLinks, pickTweetLinks } from '../server/lib/deals.mjs';
import { Store } from '../server/lib/store.mjs';
import { Engine } from '../server/engine/loop.mjs';
import { DEFAULT_CONFIG } from '../server/lib/config.mjs';
import { todayStr } from '../server/lib/util.mjs';

// ---- block 1: canonicalize invariants (server/lib/deals.mjs) -------------------

const SAMPLES = [
  'https://one.google.com/ai',
  'http://www.one.google.com/ai/',
  'https://one.google.com/ai?utm_source=x&utm_campaign=deal',
  'https://one.google.com/ai#section',
  'https://www.google.com/url?q=https%3A%2F%2Fone.google.com%2Fai',
  'https://promo.example.com/p?b=2&a=1',
  'https://promo.example.com/p?a=1&b=2',
  'https://cloud.tencent.com/act/cloudbase?from=x',
  'http://Example.COM:80/Path/?ref=abc&id=42#frag',
  'https://www.google.com/url?q=not-a-url',
];

test('invariant: canonicalizeUrl is idempotent on every sample', () => {
  for (const s of SAMPLES) {
    const once = canonicalizeUrl(s);
    assert.equal(canonicalizeUrl(once), once, `not idempotent: ${s}`);
  }
});

test('invariant: channel id is a 12-hex content hash', () => {
  for (const s of SAMPLES) {
    assert.match(channelIdFromCanonical(canonicalizeUrl(s)), /^[0-9a-f]{12}$/);
  }
});

test('invariant: URL variants of one resource share a single channel id', () => {
  const variants = [
    'https://one.google.com/ai',
    'http://www.one.google.com/ai/',
    'https://one.google.com/ai?utm_source=x',
    'https://one.google.com/ai#h',
    'https://www.google.com/url?q=https%3A%2F%2Fone.google.com%2Fai',
  ];
  assert.equal(new Set(variants.map((v) => channelIdFromCanonical(canonicalizeUrl(v)))).size, 1);
});

test('invariant: query-param order never splits a channel', () => {
  assert.equal(
    channelIdFromCanonical(canonicalizeUrl('https://promo.example.com/p?b=2&a=1')),
    channelIdFromCanonical(canonicalizeUrl('https://promo.example.com/p?a=1&b=2'))
  );
});

test('invariant: externalLinks never yields x/twitter/twimg hosts or non-http schemes', () => {
  const links = externalLinks({
    urls: [
      { expandedUrl: 'https://t.co/x' },
      { expandedUrl: 'https://x.com/a/status/1' },
      { expandedUrl: 'https://twitter.com/a/status/1' },
      { expandedUrl: 'https://mobile.twitter.com/a/status/1' },
      { expandedUrl: 'https://pbs.twimg.com/media/x.jpg' },
      { expandedUrl: 'javascript:alert(1)' },
      { expandedUrl: 'data:text/html,hi' },
      { expandedUrl: 'https://promo.example.com/deal?utm_source=x' },
    ],
  });
  assert.equal(links.length, 1);
  assert.equal(links[0].canonical, 'https://promo.example.com/deal');
  for (const l of links) assert.match(l.canonical, /^https:\/\//);
});

// ---- block 2: store contract (server/lib/store.mjs) ----------------------------

const cfg = { ...DEFAULT_CONFIG, maxChannels: 5 };

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'gf-verify-'));
}
function dealTweet(id, url, extra = {}) {
  return {
    id, handle: 'h', name: 'H',
    text: `免费 API 额度 领取 ${url}`,
    createdAt: 'Thu Dec 31 12:00:00 +0000 2026',
    tweetUrl: `https://x.com/h/status/${id}`,
    urls: [{ url: 'https://t.co/x', expandedUrl: url, displayUrl: '' }],
    favorited: false, metrics: {}, ...extra,
  };
}

test('postcondition: ingest of a new URL creates exactly one channel; repeat ingest is idempotent', () => {
  const dir = tmpDir();
  const s = new Store(dir, cfg, null);
  const tw = dealTweet('1', 'https://p.example.com/a');
  assert.equal(s.ingestTweet(tw).status, 'new');
  assert.equal(s.ingestTweet(tw).status, 'skip');
  const tw2 = dealTweet('2', 'https://www.p.example.com/a/?utm_source=tw');
  const r = s.ingestTweet(tw2);
  assert.equal(r.status, 'merged');
  assert.equal(s.channels.size, 1);
  const ch = [...s.channels.values()][0];
  assert.deepEqual(ch.sources.map((x) => x.tweetId).sort(), ['1', '2']);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('postcondition: read state survives a full store reload; unread state too', () => {
  const dir = tmpDir();
  let s = new Store(dir, cfg, null);
  s.ingestTweet(dealTweet('3', 'https://p.example.com/b'));
  s.ingestTweet(dealTweet('4', 'https://p.example.com/c'));
  const [a, b] = [...s.channels.values()];
  s.markRead(a.id, true);
  s.flush();
  s = new Store(dir, cfg, null);
  assert.equal(s.channels.get(a.id).read, true);
  assert.equal(s.channels.get(b.id).read, false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('invariant: store size never exceeds maxChannels after a burst of deals', () => {
  const dir = tmpDir();
  const s = new Store(dir, cfg, null);
  for (let i = 0; i < 12; i++) s.ingestTweet(dealTweet(`a${i}`, `https://x${i}.example.com/deal`));
  assert.ok(s.channels.size <= cfg.maxChannels, `size ${s.channels.size} > ${cfg.maxChannels}`);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('postcondition: a failed like never consumes daily quota; a duplicate like counts once', () => {
  const dir = tmpDir();
  const s = new Store(dir, cfg, null);
  s.recordLike({ tweetId: 't1', ok: false, channelId: 'nope' });
  assert.equal(s.likesToday(), 0);
  assert.equal(s.state.likes[todayStr()], undefined, 'failed like must not create a day entry');
  s.recordLike({ tweetId: 't1', ok: true, channelId: 'nope' });
  s.recordLike({ tweetId: 't1', ok: true, channelId: 'nope' });
  assert.equal(s.likesToday(), 1);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('postcondition: TTL keeps fresh unread channels, archives stale ones; a link dump makes one card with alt links', () => {
  const dir = tmpDir();
  const s = new Store(dir, { ...DEFAULT_CONFIG, retentionDays: 2 }, null);
  s.ingestTweet(dealTweet('5', 'https://ttl.example.com/old'));
  const old = [...s.channels.values()][0];
  old.lastSeenAt = new Date(Date.now() - 3 * 86400000).toISOString();
  s.ingestTweet(dealTweet('6', 'https://ttl.example.com/fresh'));
  assert.ok(!s.channels.has(old.id), 'stale channel is evicted after TTL');
  assert.equal(s.channels.size, 1);
  const dump = dealTweet('7', 'x');
  dump.urls = ['https://a.example.com/1', 'https://t.me/c', 'https://b.example.com/2', 'https://c.example.com/3', 'https://d.example.com/4']
    .map((u) => ({ url: 'https://t.co/x', expandedUrl: u, displayUrl: '' }));
  const r = s.ingestTweet(dump);
  assert.equal(r.createdIds.length, 1, 'one tweet makes one card');
  const card = s.channels.get(r.createdIds[0]);
  assert.equal(card.host, 'a.example.com', 'aggregator host demoted, best link wins');
  assert.equal(card.altLinks.length, 4, 'other links survive as alt links on the card');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('invariant: one weak deal word never qualifies; a strong deal word does', () => {
  const dir = tmpDir();
  const s = new Store(dir, { ...DEFAULT_CONFIG }, null);
  const weak = { ...dealTweet('20', 'https://weak.example.com/x'), text: '大学生 免费 3D 模型 https://weak.example.com/x' };
  assert.equal(s.ingestTweet(weak).status, 'rejected');
  const strong = { ...dealTweet('21', 'https://strong2.example.com/x'), text: '白嫖 https://strong2.example.com/x' };
  assert.equal(s.ingestTweet(strong).status, 'new');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('invariant: referral params never split a channel; aggregator links rank last in a dump', () => {
  assert.equal(canonicalizeUrl('https://t.me/k?start=a_1'), canonicalizeUrl('https://t.me/k'));
  assert.equal(canonicalizeUrl('https://example.com/p?code=ref_x'), canonicalizeUrl('https://example.com/p'));
  assert.equal(canonicalizeUrl('https://bandwagonhost.com/aff.php?aff=71142'), canonicalizeUrl('https://bandwagonhost.com/aff.php?aff=19320'));
  assert.equal(canonicalizeUrl('https://cloakbrowser.dev/?free=1'), canonicalizeUrl('https://cloakbrowser.dev/'));
  assert.equal(canonicalizeUrl('https://grok.com/plans/referral?interval=MONTHLY&sku=x'), canonicalizeUrl('https://grok.com/plans/referral'));
  const mk = (u) => { const canonical = canonicalizeUrl(u); return { raw: u, canonical, host: new URL(canonical).hostname, path: '' }; };
  const kept = pickTweetLinks(
    ['https://t.me/chan', 'https://a.example.com/1', 'https://b.example.com/2', 'https://c.example.com/3', 'https://d.example.com/4'].map(mk)
  );
  assert.deepEqual(kept.map((l) => l.host), ['a.example.com']);
});

// ---- block 3: like-gate preconditions (server/engine/loop.mjs) -----------------

function engineWith(likeOverrides = {}) {
  const dir = tmpDir();
  const c = { ...DEFAULT_CONFIG, like: { ...DEFAULT_CONFIG.like, quietHours: [], ...likeOverrides } };
  const store = new Store(dir, c, null);
  const engine = new Engine({ store, logger: null, config: c, browserManager: null, onChange: null });
  engine.running = true;
  return { dir, engine, store, c };
}

test('precondition: like allowed only when running, enabled, not liked, under cap, past nextLikeAt', () => {
  const { dir, engine, store, c } = engineWith({ maxPerDay: 2, minIntervalSec: 60, maxIntervalSec: 120 });
  engine._ingest([dealTweet('9', 'https://q.example.com/x')], { op: 'HomeTimeline' });
  const cand = engine.likeQueue[0];
  assert.equal(engine._likeGate(cand), 'ok');

  store.state.nextLikeAt = Date.now() + 60000;
  assert.equal(engine._likeGate(cand), 'wait');
  store.state.nextLikeAt = 0;

  store.state.likes[todayStr()] = { count: 2, ids: [] };
  assert.equal(engine._likeGate(cand), 'daily-cap');
  store.state.likes[todayStr()] = { count: 0, ids: [cand.tweetId] };
  assert.equal(engine._likeGate(cand), 'already');
  store.state.likes[todayStr()] = { count: 0, ids: [] };

  engine.running = false;
  assert.equal(engine._likeGate(cand), 'stopped');
  engine.running = true;
  c.like.enabled = false;
  assert.equal(engine._likeGate(cand), 'disabled');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('precondition: at most one like candidate per tweet; favorites and non-deals never queue', () => {
  const { dir, engine, store } = engineWith();
  engine._ingest([{
    id: '10', handle: 'h', name: 'H', text: '免费 API 额度 领取 https://a.example.com/1 https://b.example.com/2',
    tweetUrl: 'https://x.com/h/status/10', createdAt: '',
    urls: [{ expandedUrl: 'https://a.example.com/1' }, { expandedUrl: 'https://b.example.com/2' }],
    favorited: false, metrics: {},
  }], { op: 'HomeTimeline' });
  assert.equal(store.channels.size, 1, 'one tweet makes one card');
  assert.equal(engine.likeQueue.length, 1);

  engine._ingest([{ ...dealTweet('11', 'https://fav.example.com/x'), favorited: true }], { op: 'HomeTimeline' });
  assert.equal(engine.likeQueue.length, 1, 'already-favorited tweet must not queue');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('precondition: daily cap parks the candidate instead of burning it; already-liked still rolls off', async () => {
  const { dir, engine, store } = engineWith({ maxPerDay: 0 });
  engine._ingest([dealTweet('12', 'https://cap2.example.com/x')], { op: 'HomeTimeline' });
  assert.equal(engine.likeQueue.length, 1);
  await engine._likeStep(null);
  assert.equal(engine.likeQueue.length, 1, 'capped candidate must stay queued');
  assert.equal([...store.channels.values()][0].likeState, 'pending');
  const ch = [...store.channels.values()][0];
  ch.likeState = 'liked';
  await engine._likeStep(null);
  assert.equal(engine.likeQueue.length, 0);
  assert.equal(ch.likeState, 'skipped:already');
  fs.rmSync(dir, { recursive: true, force: true });
});

// ---- block 4: parser extraction (server/lib/parser.mjs) ------------------------

import { extractTweets } from '../server/lib/parser.mjs';
import { clampStr } from '../server/lib/util.mjs';
const homeFixture = JSON.parse(
  fs.readFileSync(new URL('../test/fixtures/home-timeline.json', import.meta.url))
);

test('postcondition: HomeTimeline fixture yields exactly the 4 live tweets (tombstone dropped, wrappers unwrapped)', () => {
  const tweets = extractTweets(homeFixture);
  assert.deepEqual(tweets.map((t) => t.id).sort(), ['1001', '1002', '1003', '1005']);
});

test('postcondition: note_tweet full text wins over the truncated legacy text', () => {
  const t = extractTweets(homeFixture).find((x) => x.id === '1003');
  assert.ok(t.text.includes('DeepSeek 开放平台新用户赠送额度'));
  assert.ok(!t.text.includes('详细看正文'));
});

test('invariant: quoted / retweeted nested results are never extracted as separate tweets', () => {
  const nested = {
    entries: [{
      itemContent: { tweet_results: { result: {
        __typename: 'Tweet', rest_id: '3001',
        core: { user_results: { result: { legacy: { screen_name: 'a', name: 'A' } } } },
        legacy: {
          full_text: 'outer', entities: { urls: [] },
          quoted_status_result: { result: { __typename: 'Tweet', rest_id: '2000', legacy: { full_text: 'old quote', entities: { urls: [] } } } },
          retweeted_status_result: { result: { __typename: 'Tweet', rest_id: '2001', legacy: { full_text: 'old rt', entities: { urls: [] } } } },
        },
      } } },
    }],
  };
  assert.deepEqual(extractTweets(nested).map((t) => t.id), ['3001']);
});

test('postcondition: clampStr never splits a surrogate pair and respects the code-point limit', () => {
  const s = '😀'.repeat(10);
  const out = clampStr(s, 5);
  assert.equal(Array.from(out).length, 5);
  let lone = false;
  for (let i = 0; i < out.length; i++) {
    const c = out.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff) { const n = out.charCodeAt(i + 1); if (!(n >= 0xdc00 && n <= 0xdfff)) lone = true; }
    else if (c >= 0xdc00 && c <= 0xdfff) { const p = out.charCodeAt(i - 1); if (!(p >= 0xd800 && p <= 0xdbff)) lone = true; }
  }
  assert.ok(!lone, 'lone surrogate present');
  assert.equal(clampStr('short', 10), 'short');
});
