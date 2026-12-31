import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { extractTweets } from '../server/lib/parser.mjs';
import { externalLinks, scoreText } from '../server/lib/deals.mjs';
import { DEFAULT_CONFIG } from '../server/lib/config.mjs';

// Sanitized capture of a real logged-in x.com/home HomeTimeline response
// (handles/names/avatars replaced with placeholders).
const real = JSON.parse(fs.readFileSync(new URL('./fixtures/real-home-timeline.json', import.meta.url)));

test('real HomeTimeline capture parses into all 35 tweets with core fields', () => {
  const tweets = extractTweets(real);
  assert.equal(tweets.length, 35);
  for (const t of tweets) {
    assert.ok(t.id, 'missing id');
    assert.ok(t.text.length > 0, `empty text for ${t.id}`);
    assert.ok(t.handle, `missing handle for ${t.id}`);
    assert.ok(t.tweetUrl.includes(t.id));
  }
});

test('real capture yields external links and deal scoring works on real text', () => {
  const tweets = extractTweets(real);
  const withUrls = tweets.filter((t) => t.urls.length > 0);
  assert.ok(withUrls.length >= 5, `expected several tweets with urls, got ${withUrls.length}`);
  const linkCandidates = withUrls.flatMap((t) => externalLinks(t));
  assert.ok(linkCandidates.length > 0, 'expected at least one external link after filtering');

  let dealLike = 0;
  let noise = 0;
  for (const t of tweets) {
    const s = scoreText(t.text, DEFAULT_CONFIG);
    if (s.score >= DEFAULT_CONFIG.dealThreshold) dealLike++;
    else noise++;
  }
  assert.ok(dealLike > 0 && noise > 0, `expected a mix, got dealLike=${dealLike} noise=${noise}`);
});
