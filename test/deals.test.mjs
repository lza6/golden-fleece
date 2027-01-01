import test from 'node:test';
import assert from 'node:assert/strict';
import { canonicalizeUrl, channelIdFromCanonical, scoreText, externalLinks, hostOf, pathDisplayOf, pickTweetLinks } from '../server/lib/deals.mjs';
import { DEFAULT_CONFIG } from '../server/lib/config.mjs';

test('canonicalizeUrl strips tracking params, www, trailing slash, fragments', () => {
  assert.equal(
    canonicalizeUrl('http://www.Example.com/Act/One/?utm_source=x&utm_medium=y&id=42#frag'),
    'https://example.com/Act/One?id=42'
  );
  assert.equal(canonicalizeUrl('https://example.com/path/'), 'https://example.com/path');
  assert.equal(canonicalizeUrl('https://example.com/'), 'https://example.com/');
  assert.equal(canonicalizeUrl('https://example.com/a?ref=abc&fbclid=zzz'), 'https://example.com/a');
});

test('canonicalizeUrl unwraps common redirectors', () => {
  assert.equal(
    canonicalizeUrl('https://www.google.com/url?q=https%3A%2F%2Fpromo.example.com%2Fdeal%3Futm_source%3Dx&sa=D'),
    'https://promo.example.com/deal'
  );
  assert.equal(
    canonicalizeUrl('https://l.facebook.com/l.php?u=https%3A%2F%2Fpromo.example.com%2Fdeal&h=abc'),
    'https://promo.example.com/deal'
  );
});

test('canonicalizeUrl is idempotent', () => {
  const samples = [
    'https://one.google.com/ai?utm_source=x',
    'http://www.example.com/a/b/?x=1&utm_campaign=2#h',
    'https://cloud.tencent.com/act/cloudbase?from=x',
    'https://example.com/p?ref=abc',
  ];
  for (const s of samples) {
    const once = canonicalizeUrl(s);
    assert.equal(canonicalizeUrl(once), once, `not idempotent: ${s}`);
  }
});

test('variants of the same URL map to one channel id', () => {
  const variants = [
    'https://one.google.com/ai',
    'http://www.one.google.com/ai/',
    'https://one.google.com/ai?utm_source=x&utm_campaign=deal',
    'https://one.google.com/ai#section',
    'https://www.google.com/url?q=https%3A%2F%2Fone.google.com%2Fai',
  ];
  const ids = new Set(variants.map((v) => channelIdFromCanonical(canonicalizeUrl(v))));
  assert.equal(ids.size, 1, `expected 1 channel id, got ${[...ids].join(',')}`);
  assert.ok([...ids][0] && [...ids][0].length === 12, 'channel id must be a 12-hex string');
});

test('query param order does not split one resource into two channels', () => {
  const a = channelIdFromCanonical(canonicalizeUrl('https://promo.example.com/p?b=2&a=1'));
  const b = channelIdFromCanonical(canonicalizeUrl('https://promo.example.com/p?a=1&b=2'));
  assert.equal(a, b);
});

test('channel id is a fixed content hash (stable across processes/restarts)', () => {
  assert.equal(channelIdFromCanonical(canonicalizeUrl('https://one.google.com/ai')), '10a17466943a');
});

test('canonicalizeUrl never throws on non-URL redirect params', () => {
  assert.equal(typeof canonicalizeUrl('https://www.google.com/url?q=search+term'), 'string');
  assert.equal(typeof canonicalizeUrl('https://l.facebook.com/l.php?u=not%20a%20url'), 'string');
});

test('different pages on the same host stay distinct', () => {
  const a = channelIdFromCanonical(canonicalizeUrl('https://cloud.tencent.com/act/cloudbase'));
  const b = channelIdFromCanonical(canonicalizeUrl('https://cloud.tencent.com/act/other'));
  assert.notEqual(a, b);
});

test('scoreText: deals pass the threshold, small talk does not, interest boosts', () => {
  const cfg = DEFAULT_CONFIG;
  const deal = scoreText('Google AI Pro 学生版免费 1 年！今晚24:00截止', cfg);
  assert.ok(deal.score >= cfg.dealThreshold, `score=${deal.score}`);
  const smalltalk = scoreText('今天天气不错，出去走走看看', cfg);
  assert.ok(smalltalk.score < cfg.dealThreshold, `score=${smalltalk.score}`);
  const boosted = scoreText('免费 API token 额度领取', cfg);
  assert.ok(boosted.score >= 5);
  assert.ok(boosted.hits.includes('免费'));
});

test('externalLinks drops x.com/t.co/twimg and dedupes by canonical url', () => {
  const tweet = {
    urls: [
      { expandedUrl: 'https://t.co/x' },
      { expandedUrl: 'https://x.com/a/status/1' },
      { expandedUrl: 'https://twitter.com/a/status/1' },
      { expandedUrl: 'https://mobile.twitter.com/a/status/1' },
      { expandedUrl: 'https://pic.twitter.com/abc.jpg' },
      { expandedUrl: 'https://pbs.twimg.com/media/abc.jpg' },
      { expandedUrl: 'https://promo.example.com/deal?utm_source=x' },
      { expandedUrl: 'https://www.promo.example.com/deal/' },
    ],
  };
  const links = externalLinks(tweet);
  assert.equal(links.length, 1);
  assert.equal(links[0].canonical, 'https://promo.example.com/deal');
  assert.equal(links[0].host, 'promo.example.com');
});

test('canonicalizeUrl strips referral/invite params seen splitting one channel', () => {
  assert.equal(canonicalizeUrl('https://t.me/kuai?start=a_123'), 'https://t.me/kuai');
  assert.equal(canonicalizeUrl('https://nexus.fireworks.ai/pass?code=ref_abc'), 'https://nexus.fireworks.ai/pass');
  assert.equal(canonicalizeUrl('https://nodeowlx.com/go/attvps?pid=3'), 'https://nodeowlx.com/go/attvps');
  assert.equal(canonicalizeUrl('https://makefun.ai/app?coupon=SAVE'), 'https://makefun.ai/app');
  assert.equal(canonicalizeUrl('https://example.com/p?userCode=abc'), 'https://example.com/p');
  assert.equal(canonicalizeUrl('https://grok.com/grok-5-beta?mwbv=true'), 'https://grok.com/grok-5-beta');
  // real resource params stay
  assert.equal(canonicalizeUrl('https://example.com/watch?v=1&id=2&list=3'), 'https://example.com/watch?id=2&list=3&v=1');
});

test('pickTweetLinks caps a link-dump tweet at 3 channels, aggregators last', () => {
  const mk = (u) => ({ raw: u, canonical: canonicalizeUrl(u), host: hostOf(canonicalizeUrl(u)), path: pathDisplayOf(canonicalizeUrl(u)) });
  const small = [mk('https://a.example.com/1'), mk('https://t.me/chan')];
  assert.equal(pickTweetLinks(small).length, 2); // small tweets keep everything
  const dump = [
    mk('https://t.me/chan'),
    mk('https://a.example.com/1'),
    mk('https://linktr.ee/x'),
    mk('https://b.example.com/2'),
    mk('https://c.example.com/3'),
    mk('https://d.example.com/4'),
  ];
  const kept = pickTweetLinks(dump);
  assert.deepEqual(kept.map((l) => l.host), ['a.example.com', 'b.example.com', 'c.example.com']);
});
