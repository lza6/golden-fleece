// Parses X GraphQL timeline responses (captured passively from the page's own
// network traffic) into normalized tweet objects.

export const TIMELINE_OPS = new Set([
  'HomeTimeline',
  'HomeLatestTimeline',
  'SearchTimeline',
  'TweetDetail',
  'UserTweets',
  'UserTweetsAndReplies',
  'ListLatestTweetsTimeline',
]);

export function operationNameFromUrl(url) {
  try {
    const p = new URL(url, 'https://x.com').pathname.split('/').filter(Boolean);
    return p[p.length - 1] || '';
  } catch {
    return '';
  }
}

function pickUser(t) {
  const u = t?.core?.user_results?.result || t?.user_results?.result || null;
  const handle =
    u?.legacy?.screen_name || u?.core?.screen_name || t?.legacy?.user?.screen_name || '';
  const name = u?.legacy?.name || u?.core?.name || t?.legacy?.user?.name || '';
  const verified = !!(u?.is_blue_verified ?? u?.legacy?.verified ?? false);
  return { handle, name, verified };
}

// Normalizes one `tweet_results.result` node. Returns null if it isn't a real tweet.
export function normalizeTweetResult(r) {
  if (!r || typeof r !== 'object') return null;
  if (r.__typename === 'TweetTombstone') return null;
  // TweetWithVisibilityResults wraps the real tweet under `.tweet`
  const t = r.tweet && typeof r.tweet === 'object' && r.tweet.rest_id ? r.tweet : r;
  if (!t.rest_id || !t.legacy) return null;

  const legacy = t.legacy;
  const note = t.note_tweet?.note_tweet_results?.result;
  const text = String(note?.text ?? legacy.full_text ?? '');

  const urlNodes = [...(legacy.entities?.urls || []), ...(note?.entity_set?.urls || [])];
  const urls = [];
  const seen = new Set();
  for (const u of urlNodes) {
    const expanded = u.expanded_url || u.url || '';
    if (!expanded || seen.has(expanded)) continue;
    seen.add(expanded);
    urls.push({ url: u.url || '', expandedUrl: expanded, displayUrl: u.display_url || '' });
  }

  const user = pickUser(t);
  const id = String(t.rest_id);
  const tweetUrl = user.handle
    ? `https://x.com/${user.handle}/status/${id}`
    : `https://x.com/i/status/${id}`;

  return {
    id,
    handle: user.handle,
    name: user.name,
    verified: user.verified,
    text,
    createdAt: legacy.created_at || '',
    tweetUrl,
    urls,
    favorited: !!legacy.favorited,
    bookmarked: !!legacy.bookmarked,
    isReply: !!legacy.in_reply_to_status_id_str,
    inReplyToId: legacy.in_reply_to_status_id_str || null,
    metrics: {
      likes: Number(legacy.favorite_count ?? 0),
      reposts: Number(legacy.retweet_count ?? 0),
      replies: Number(legacy.reply_count ?? 0),
      bookmarks: Number(legacy.bookmark_count ?? 0),
      views: Number(t.views?.count ?? legacy.views?.count ?? 0) || 0,
    },
  };
}

// Walks an arbitrary GraphQL response and pulls out every tweet it can find.
// Works for HomeTimeline, SearchTimeline, TweetDetail and future variants that
// keep using the `tweet_results` convention.
export function extractTweets(json) {
  const out = [];
  const seen = new Set();

  const take = (result) => {
    const tw = normalizeTweetResult(result);
    if (tw && !seen.has(tw.id)) {
      seen.add(tw.id);
      out.push(tw);
    }
  };

  // Nested retweets / quoted tweets carry a full tweet object under these keys;
  // walking into them would ingest the *original* tweet as if it were new.
  const SKIP_KEYS = new Set(['tweet_results', 'retweeted_status_result', 'quoted_status_result']);

  const visit = (o) => {
    if (!o || typeof o !== 'object') return;
    if (Array.isArray(o)) {
      for (const it of o) visit(it);
      return;
    }
    if (o.tweet_results && typeof o.tweet_results === 'object') {
      take(o.tweet_results.result);
    }
    // entries whose payload sits directly on `result` (e.g. some detail views)
    if (o.__typename && typeof o.rest_id !== 'undefined' && o.legacy) {
      take(o);
    }
    for (const [k, v] of Object.entries(o)) {
      if (SKIP_KEYS.has(k)) continue;
      if (v && typeof v === 'object') visit(v);
    }
  };

  visit(json);
  return out;
}
