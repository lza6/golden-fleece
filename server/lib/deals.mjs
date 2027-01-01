import crypto from 'node:crypto';

// Hosts that are never a "channel" link (the platform itself / media CDNs).
const BLOCKED_HOSTS = new Set([
  'x.com', 'twitter.com', 't.co', 'pic.twitter.com', 'pbs.twimg.com',
  'video.twimg.com', 'abs.twimg.com', 'twimg.com', 'fxtwitter.com',
  'vxtwitter.com', 'mobile.twitter.com',
]);

// Query params that only track clicks / display preferences and never change the page.
const TRACKING_PARAMS = [
  /^utm_/i, /^fbclid$/i, /^gclid$/i, /^yclid$/i, /^msclkid$/i, /^twclid$/i,
  /^ttclid$/i, /^igshid$/i, /^mc_cid$/i, /^mc_eid$/i, /^_hsenc$/i, /^_hsmi$/i,
  /^ref_src$/i, /^ref_url$/i, /^__twitter_impression$/i, /^share_id$/i,
  /^trk$/i, /^mkt_tok$/i, /^ref$/i, /^referrer$/i, /^spm$/i, /^scm$/i,
  // display/locale/promo-only params seen splitting one page into several cards
  /^lang$/i, /^hl$/i, /^source$/i, /^is_free$/i, /^pli$/i, /^g1_landing_page$/i,
  /^usp$/i, /^ouid$/i, /^rtpof$/i, /^sd$/i, /^highlight$/i, /^chat_template$/i,
  /^promo_campaign$/i, /^cta_tab$/i, /^highlight_plan$/i, /^mweb_fallback$/i, /^cta$/i,
  // referral / invite codes (t.me?start=, ?code=, ?pid=, ?coupon=, ?userCode=, ...)
  /^start$/i, /^code$/i, /^pid$/i, /^coupon$/i, /^c$/i, /^ref_code$/i,
  /^usercode$/i, /^invite$/i, /^mwbv$/i,
];

// One tweet can carry a whole link-dump ("50 free backlinks: 1. ... 50. ...").
// It becomes at most this many channels; the rest would repeat the same summary
// dozens of times on the board. A link that resurfaces in another tweet can
// still become a channel then.
export const MAX_LINKS_PER_TWEET = 3;

// Community/announcement hosts — rarely the actual deal site. They are only
// demoted when a tweet has more links than the cap.
const SECONDARY_HOSTS = new Set([
  't.me', 'telegram.me', 'linktr.ee', 'linkin.bio', 'beacons.ai', 'bio.link',
  'discord.gg', 'discord.com', 'youtube.com', 'youtu.be', 'b23.tv',
  'weibo.com', 'instagram.com', 'facebook.com', 'reddit.com', 'medium.com', 'mp.weixin.qq.com',
]);
export function isSecondaryHost(host) {
  return SECONDARY_HOSTS.has(String(host || '').toLowerCase());
}

// Picks the links of one tweet that become channels: everything when the tweet
// is small, otherwise the first MAX_LINKS_PER_TWEET non-secondary hosts.
export function pickTweetLinks(links) {
  if (links.length <= MAX_LINKS_PER_TWEET) return links;
  return [...links]
    .sort((a, b) => Number(isSecondaryHost(a.host)) - Number(isSecondaryHost(b.host)))
    .slice(0, MAX_LINKS_PER_TWEET);
}

function unwrapRedirector(u) {
  const host = u.hostname.toLowerCase();
  try {
    if (/(^|\.)google\.[a-z.]+$/.test(host) && u.pathname === '/url') {
      const q = u.searchParams.get('q') || u.searchParams.get('url');
      if (q && /^https?:\/\//i.test(q)) return new URL(q);
    }
    if (host === 'l.facebook.com' && u.pathname === '/l.php') {
      const q = u.searchParams.get('u');
      if (q && /^https?:\/\//i.test(q)) return new URL(q);
    }
    if (host === 'www.youtube.com' && u.pathname === '/redirect') {
      const q = u.searchParams.get('q');
      if (q && /^https?:\/\//i.test(q)) return new URL(q);
    }
  } catch {
    /* keep original */
  }
  return u;
}

// Idempotent URL canonicalization: the dedupe key is derived from this.
export function canonicalizeUrl(raw) {
  let s = String(raw || '').trim();
  if (!s) return '';
  try {
    let u = new URL(s);
    u = unwrapRedirector(u);
    if (u.protocol === 'http:') u.protocol = 'https:';
    if (u.protocol !== 'https:') return u.toString();
    u.hostname = u.hostname.toLowerCase().replace(/^www\./, '');
    if (u.hostname === 'github.com') {
      // GitHub paths are case-insensitive and .git is a clone suffix
      u.pathname = u.pathname.toLowerCase().replace(/\.git$/, '');
    }
    if (u.port === '443') u.port = '';
    u.hash = '';
    for (const key of [...u.searchParams.keys()]) {
      if (TRACKING_PARAMS.some((re) => re.test(key))) u.searchParams.delete(key);
    }
    // param order must not split one resource into two channels
    u.searchParams.sort();
    if (u.pathname.length > 1) u.pathname = u.pathname.replace(/\/+$/, '');
    let out = u.toString();
    // URL.toString adds a trailing "?" when search is empty on some inputs
    out = out.replace(/\?$/, '');
    if (out.endsWith('/') && new URL(out).pathname !== '/') out = out.slice(0, -1);
    return out;
  } catch {
    return s;
  }
}

export function channelIdFromCanonical(canonicalUrl) {
  return crypto.createHash('sha1').update(canonicalUrl).digest('hex').slice(0, 12);
}

export function hostOf(canonicalUrl) {
  try {
    return new URL(canonicalUrl).hostname;
  } catch {
    return '';
  }
}

export function pathDisplayOf(canonicalUrl) {
  try {
    const u = new URL(canonicalUrl);
    const p = (u.pathname === '/' ? '' : u.pathname) + (u.search || '');
    return p.length > 64 ? p.slice(0, 61) + '…' : p;
  } catch {
    return '';
  }
}

// Scores how "deal-like" a tweet is. Deal words weigh 2, interest words 1.
// A term that is already a deal keyword is not counted again as an interest
// (e.g. 免费/free/额度 live in both lists), and callers must require at least
// one deal-word hit — interests alone can never make a tweet a deal.
export function scoreText(text, cfg) {
  const lower = String(text || '').toLowerCase();
  const dealSet = new Set((cfg.dealKeywords || []).map((k) => String(k).toLowerCase()));
  const dealHits = [];
  const interestHits = [];
  let score = 0;
  for (const kw of cfg.dealKeywords || []) {
    if (kw && lower.includes(String(kw).toLowerCase())) {
      dealHits.push(kw);
      score += 2;
    }
  }
  for (const kw of cfg.interests || []) {
    if (!kw) continue;
    const l = String(kw).toLowerCase();
    if (dealSet.has(l)) continue; // no double counting
    if (lower.includes(l)) {
      interestHits.push(kw);
      score += 1;
    }
  }
  return { score, hits: [...new Set([...dealHits, ...interestHits])], dealHits };
}

// External (non-X) links a tweet points to, canonicalized and de-duplicated.
export function externalLinks(tweet) {
  const out = [];
  const seen = new Set();
  for (const u of tweet.urls || []) {
    const raw = u.expandedUrl || u.url || '';
    if (!raw) continue;
    let host;
    try {
      const parsed = new URL(raw);
      // only real web links become channels — javascript: / data: etc. never do
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') continue;
      host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    } catch {
      continue;
    }
    if (BLOCKED_HOSTS.has(host) || host.endsWith('.twimg.com')) continue;
    const canonical = canonicalizeUrl(raw);
    if (!canonical || seen.has(canonical)) continue;
    seen.add(canonical);
    out.push({ raw, canonical, host: hostOf(canonical), path: pathDisplayOf(canonical) });
  }
  return out;
}
