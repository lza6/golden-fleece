import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { extractTweets, normalizeTweetResult, operationNameFromUrl } from '../server/lib/parser.mjs';

const home = JSON.parse(fs.readFileSync(new URL('./fixtures/home-timeline.json', import.meta.url)));
const search = JSON.parse(fs.readFileSync(new URL('./fixtures/search-timeline.json', import.meta.url)));

test('operationNameFromUrl reads the GraphQL operation name', () => {
  assert.equal(operationNameFromUrl('https://x.com/i/api/graphql/abc123XYZ/HomeTimeline?variables=%7B%7D&features=%7B%7D'), 'HomeTimeline');
  assert.equal(operationNameFromUrl('https://x.com/i/api/graphql/qid/SearchTimeline'), 'SearchTimeline');
  assert.equal(operationNameFromUrl('/not-a-url'), 'not-a-url');
});

test('extractTweets finds tweets across entry shapes in HomeTimeline fixture', () => {
  const tweets = extractTweets(home);
  const ids = tweets.map((t) => t.id).sort();
  assert.deepEqual(ids, ['1001', '1002', '1003', '1005']);
  const byId = Object.fromEntries(tweets.map((t) => [t.id, t]));

  // plain Tweet
  assert.equal(byId['1001'].handle, 'yangmao_hunter');
  assert.equal(byId['1001'].name, '羊毛猎手');
  assert.ok(byId['1001'].text.includes('Google AI Pro'));
  assert.equal(byId['1001'].urls[0].expandedUrl, 'https://one.google.com/ai?utm_source=x&utm_campaign=deal');
  assert.equal(byId['1001'].tweetUrl, 'https://x.com/yangmao_hunter/status/1001');
  assert.equal(byId['1001'].metrics.likes, 120);
  assert.equal(byId['1001'].metrics.views, 12345);

  // TweetWithVisibilityResults wrapper + favorited flag
  assert.equal(byId['1002'].handle, 'freeapi_daily');
  assert.equal(byId['1002'].favorited, true);
  assert.equal(byId['1002'].urls.length, 2);

  // note_tweet full text wins over legacy truncated text
  assert.ok(byId['1003'].text.includes('DeepSeek 开放平台新用户赠送额度'));
  assert.ok(!byId['1003'].text.includes('详细看正文'));
  assert.equal(byId['1003'].urls.length, 1);

  // module-nested item is still picked up
  assert.equal(byId['1005'].handle, 'nested_item');
});

test('extractTweets handles SearchTimeline fixture and skips tombstones', () => {
  const tweets = extractTweets(search);
  assert.deepEqual(tweets.map((t) => t.id).sort(), ['2001', '2002']);
  const t = tweets.find((x) => x.id === '2001');
  assert.equal(t.handle, 'vps_freebie');
  assert.ok(t.urls[0].expandedUrl.startsWith('https://cloud.example.net/free-trial'));
});

test('normalizeTweetResult rejects tombstones and garbage', () => {
  assert.equal(normalizeTweetResult({ __typename: 'TweetTombstone' }), null);
  assert.equal(normalizeTweetResult({}), null);
  assert.equal(normalizeTweetResult(null), null);
});

test('quoted / retweeted nested tweets are not extracted as separate tweets', () => {
  const nested = {
    data: {
      x: {
        instructions: [
          {
            entries: [
              {
                itemContent: {
                  tweet_results: {
                    result: {
                      __typename: 'Tweet',
                      rest_id: '3001',
                      core: { user_results: { result: { legacy: { screen_name: 'quoter', name: 'Q' } } } },
                      legacy: {
                        full_text: '外推报价 https://t.co/q1',
                        entities: { urls: [{ url: 'https://t.co/q1', expanded_url: 'https://promo.example.com/q', display_url: 'promo.example.com/q' }] },
                        quoted_status_result: {
                          result: {
                            __typename: 'Tweet',
                            rest_id: '2000',
                            core: { user_results: { result: { legacy: { screen_name: 'original', name: 'O' } } } },
                            legacy: { full_text: '被引用的旧推', entities: { urls: [] } },
                          },
                        },
                        retweeted_status_result: {
                          result: {
                            __typename: 'Tweet',
                            rest_id: '2001',
                            core: { user_results: { result: { legacy: { screen_name: 'orig2', name: 'O2' } } } },
                            legacy: { full_text: '被转推的旧推', entities: { urls: [] } },
                          },
                        },
                      },
                    },
                  },
                },
              },
            ],
          },
        ],
      },
    },
  };
  const tweets = extractTweets(nested);
  assert.deepEqual(tweets.map((t) => t.id), ['3001']);
});
