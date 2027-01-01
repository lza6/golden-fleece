import { TIMELINE_OPS, extractTweets, operationNameFromUrl } from '../lib/parser.mjs';

const attached = new WeakSet();

// Passively listens to the page's own GraphQL responses (the site calls them
// itself); nothing is forged or replayed.
export function attachCapture(page, onBatch, logger) {
  if (attached.has(page)) return false;
  attached.add(page);
  page.on('response', async (res) => {
    try {
      const url = res.url();
      if (!url.includes('/i/api/graphql/')) return;
      if (res.status() !== 200) return;
      const op = operationNameFromUrl(url);
      if (!TIMELINE_OPS.has(op)) return;
      const body = await res.body();
      if (!body || body.length < 200) return;
      const json = JSON.parse(body.toString('utf8'));
      const tweets = extractTweets(json);
      logger?.info('capture', 'graphql timeline response', { op, bytes: body.length, tweets: tweets.length });
      if (tweets.length) onBatch(tweets, { op, url });
    } catch (e) {
      // body can vanish mid-flight (navigation) — not an incident
      const msg = String(e?.message || e);
      if (!/target .*closed|no resource with given identifier/i.test(msg)) {
        logger?.warn('capture', 'response parse failed', { err: msg.slice(0, 140) });
      }
    }
  });
  return true;
}
