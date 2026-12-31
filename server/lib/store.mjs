import fs from 'node:fs';
import path from 'node:path';
import { clampStr, nowIso, todayStr } from './util.mjs';
import { channelIdFromCanonical, externalLinks, scoreText } from './deals.mjs';

const SEEN_CAP = 30000;

export class Store {
  constructor(dataDir, cfg, logger) {
    this.dir = dataDir;
    this.cfg = cfg;
    this.log = logger;
    this.channels = new Map(); // id -> channel
    this.seen = [];            // processed tweet ids, FIFO capped
    this.seenSet = new Set();
    this.state = { likes: {}, lastLikeAt: 0, nextLikeAt: 0, keywordIdx: 0, rounds: 0, stats: { tweetsScanned: 0, dealsFound: 0, rejected: 0 } };
    this._saveTimer = null;
    fs.mkdirSync(dataDir, { recursive: true });
    this._load();
  }

  _load() {
    try {
      const cl = JSON.parse(fs.readFileSync(path.join(this.dir, 'channels.json'), 'utf8'));
      for (const ch of cl.channels || []) this.channels.set(ch.id, ch);
    } catch { /* first run */ }
    try {
      const st = JSON.parse(fs.readFileSync(path.join(this.dir, 'state.json'), 'utf8'));
      this.state = { ...this.state, ...st };
      this.state.stats = { ...{ tweetsScanned: 0, dealsFound: 0, rejected: 0 }, ...(st.stats || {}) };
      this.state.likes = st.likes || {};
    } catch { /* first run */ }
    try {
      const sn = JSON.parse(fs.readFileSync(path.join(this.dir, 'seen.json'), 'utf8'));
      this.seen = Array.isArray(sn.ids) ? sn.ids : [];
      this.seenSet = new Set(this.seen);
    } catch { /* first run */ }
  }

  saveSoon() {
    if (this._saveTimer) return;
    this._saveTimer = setTimeout(() => {
      this._saveTimer = null;
      this.flush();
    }, 400);
  }

  flush() {
    if (this._saveTimer) { clearTimeout(this._saveTimer); this._saveTimer = null; }
    try {
      fs.writeFileSync(path.join(this.dir, 'channels.json'), JSON.stringify({ version: 1, updatedAt: nowIso(), channels: [...this.channels.values()] }));
      fs.writeFileSync(path.join(this.dir, 'state.json'), JSON.stringify(this.state, null, 1));
      fs.writeFileSync(path.join(this.dir, 'seen.json'), JSON.stringify({ ids: this.seen }));
    } catch (e) {
      this.log?.error('store', 'save failed', { err: String(e?.message || e) });
    }
  }

  // ---- dedupe aware ingestion -------------------------------------------------

  ingestTweet(tweet, { via = 'home' } = {}) {
    const st = this.state.stats;
    if (this.seenSet.has(tweet.id)) return { status: 'skip', channels: [] };
    this.seenSet.add(tweet.id);
    this.seen.push(tweet.id);
    if (this.seen.length > SEEN_CAP) {
      const drop = this.seen.splice(0, this.seen.length - SEEN_CAP);
      for (const id of drop) this.seenSet.delete(id);
    }
    st.tweetsScanned++;

    const { score, hits } = scoreText(tweet.text, this.cfg);
    if (score < (this.cfg.dealThreshold ?? 3)) {
      st.rejected++;
      this.saveSoon();
      return { status: 'rejected', channels: [], score, hits };
    }

    const links = externalLinks(tweet);
    if (!links.length) {
      st.rejected++;
      this.saveSoon();
      return { status: 'rejected', channels: [], score, hits };
    }

    st.dealsFound++;
    const channels = [];
    const createdIds = [];
    for (const link of links) {
      const id = channelIdFromCanonical(link.canonical);
      let ch = this.channels.get(id);
      const source = {
        tweetId: tweet.id,
        handle: tweet.handle,
        name: tweet.name,
        tweetUrl: tweet.tweetUrl,
        via,
        createdAt: tweet.createdAt || '',
        excerpt: clampStr(tweet.text, 220),
        seenAt: nowIso(),
      };
      if (ch) {
        if (!ch.sources.some((s) => s.tweetId === tweet.id)) ch.sources.push(source);
        ch.lastSeenAt = nowIso();
        ch.score = Math.max(ch.score, score);
        for (const h of hits) if (!ch.tags.includes(h)) ch.tags.push(h);
        channels.push(ch);
      } else {
        createdIds.push(id);
        ch = {
          id,
          url: link.canonical,
          canonicalUrl: link.canonical,
          host: link.host,
          path: link.path,
          summary: clampStr(tweet.text, 900),
          tags: hits,
          score,
          sources: [source],
          read: false,
          readAt: null,
          likeState: null, // null | pending | liked | skipped:<reason>
          firstSeenAt: nowIso(),
          lastSeenAt: nowIso(),
        };
        this.channels.set(id, ch);
        channels.push(ch);
      }
    }
    this.evictIfNeeded();
    this.saveSoon();
    return { status: createdIds.length ? 'new' : 'merged', channels, createdIds, score, hits };
  }

  evictIfNeeded() {
    const max = this.cfg.maxChannels ?? 5000;
    if (this.channels.size <= max) return;
    const removable = [...this.channels.values()]
      .filter((c) => c.read)
      .sort((a, b) => new Date(a.lastSeenAt) - new Date(b.lastSeenAt) || new Date(a.firstSeenAt) - new Date(b.firstSeenAt));
    const all = [...this.channels.values()].sort((a, b) => new Date(a.lastSeenAt) - new Date(b.lastSeenAt));
    for (const ch of [...removable, ...all]) {
      if (this.channels.size <= max) break;
      this.channels.delete(ch.id);
      this._archive(ch);
      this.log?.info('store', 'evicted channel', { id: ch.id, host: ch.host });
    }
  }

  _archive(ch) {
    try {
      const dir = path.join(this.dir, 'archive');
      fs.mkdirSync(dir, { recursive: true });
      fs.appendFileSync(path.join(dir, `${todayStr()}.jsonl`), JSON.stringify(ch) + '\n');
      // keep archive bounded: only the 14 most recent day files
      const files = fs.readdirSync(dir).filter((f) => /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(f)).sort();
      while (files.length > 14) fs.unlinkSync(path.join(dir, files.shift()));
    } catch { /* archive is best effort */ }
  }

  markRead(id, read = true) {
    const ch = this.channels.get(id);
    if (!ch) return false;
    ch.read = !!read;
    ch.readAt = read ? nowIso() : null;
    this.saveSoon();
    return true;
  }

  setLikeState(channelId, tweetId, likeState) {
    const ch = this.channels.get(channelId);
    if (!ch) return;
    ch.likeState = likeState;
    const src = ch.sources.find((s) => s.tweetId === tweetId);
    if (src) src.liked = likeState === 'liked';
    this.saveSoon();
  }

  recordLike({ tweetId, ok, channelId }) {
    const today = todayStr();
    const day = (this.state.likes[today] ||= { count: 0, ids: [] });
    const now = Date.now();
    this.state.lastLikeAt = now;
    const like = this.cfg.like || {};
    const min = (like.minIntervalSec ?? 60) * 1000;
    const max = (like.maxIntervalSec ?? 150) * 1000;
    this.state.nextLikeAt = now + min + Math.random() * Math.max(0, max - min);
    if (ok === true || ok === 'already') {
      if (!day.ids.includes(tweetId)) {
        day.ids.push(tweetId);
        day.count++;
      }
      if (channelId) this.setLikeState(channelId, tweetId, 'liked');
    }
    // keep only a week of like ledgers
    const days = Object.keys(this.state.likes).sort();
    while (days.length > 8) delete this.state.likes[days.shift()];
    this.saveSoon();
  }

  likesToday() {
    return this.state.likes[todayStr()]?.count || 0;
  }

  nextKeywordIdx(n) {
    if (!n) return 0;
    const idx = (this.state.keywordIdx || 0) % n;
    this.state.keywordIdx = (idx + 1) % n;
    this.saveSoon();
    return idx;
  }

  bumpRounds() {
    this.state.rounds = (this.state.rounds || 0) + 1;
    this.saveSoon();
  }

  list() {
    return [...this.channels.values()].sort((a, b) => new Date(b.firstSeenAt) - new Date(a.firstSeenAt));
  }

  stats() {
    let unread = 0;
    for (const c of this.channels.values()) if (!c.read) unread++;
    return {
      channels: this.channels.size,
      unread,
      tweetsScanned: this.state.stats.tweetsScanned,
      dealsFound: this.state.stats.dealsFound,
      rejected: this.state.stats.rejected,
      rounds: this.state.rounds,
      likesToday: this.likesToday(),
    };
  }
}
