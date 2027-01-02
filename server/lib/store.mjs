import fs from 'node:fs';
import path from 'node:path';
import { clampStr, nowIso, todayStr } from './util.mjs';
import { canonicalizeUrl, channelIdFromCanonical, externalLinks, hostOf, pathDisplayOf, scoreText, pickTweetLinks, isSecondaryHost, MAX_LINKS_PER_TWEET } from './deals.mjs';

const SEEN_CAP = 30000;

function mergeAltLinks(ch, urls) {
  if (!Array.isArray(ch.altLinks)) ch.altLinks = [];
  for (const u of urls) {
    if (u && u !== ch.canonicalUrl && ch.altLinks.length < 5 && !ch.altLinks.includes(u)) ch.altLinks.push(u);
  }
}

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
    this.onChange = null; // (channelIds: string[]) => void — lets the server push deltas
    this.onRemove = null; // (channelIds: string[]) => void — evicted channels
    fs.mkdirSync(dataDir, { recursive: true });
    this._load();
  }

  _emit(ids) {
    if (!ids || !ids.length || !this.onChange) return;
    try { this.onChange(ids); } catch { /* listener error */ }
  }

  _emitRemoved(ids) {
    if (!ids || !ids.length || !this.onRemove) return;
    try { this.onRemove(ids); } catch { /* listener error */ }
  }

  // Reads a JSON file; missing file = first run (null), unparseable file is
  // preserved aside so a corrupt state can never be silently overwritten.
  _readJsonFile(name) {
    const file = path.join(this.dir, name);
    let raw;
    try { raw = fs.readFileSync(file, 'utf8'); } catch { return null; }
    try {
      return JSON.parse(raw);
    } catch (e) {
      try { fs.renameSync(file, `${file}.corrupt-${Date.now()}`); } catch { /* keep going */ }
      this.log?.error('store', '数据文件损坏，已改名保留', { file: name, err: String(e?.message || e).slice(0, 80) });
      return null;
    }
  }

  _load() {
    const cl = this._readJsonFile('channels.json');
    if (cl) {
      for (const ch of cl.channels || []) {
        if (!ch || !ch.id) continue;
        if (!Array.isArray(ch.sources)) ch.sources = [];
        if (!Array.isArray(ch.tags)) ch.tags = [];
        this.channels.set(ch.id, ch);
      }
    }
    const st = this._readJsonFile('state.json');
    if (st) {
      this.state = { ...this.state, ...st };
      this.state.stats = { tweetsScanned: 0, dealsFound: 0, rejected: 0, ...(st.stats || {}) };
      this.state.likes = st.likes || {};
    }
    const sn = this._readJsonFile('seen.json');
    if (sn) {
      this.seen = Array.isArray(sn.ids) ? sn.ids : [];
      this.seenSet = new Set(this.seen);
    }
    this._migrateLoadedChannels();
  }

  // Re-canonicalizes stored channels with the current rules and merges any
  // that now share an id (older data was canonicalized with weaker rules).
  _migrateLoadedChannels() {
    let changed = 0;
    let merged = 0;
    for (const ch of [...this.channels.values()]) {
      const before = ch.canonicalUrl || ch.url || '';
      const canon = canonicalizeUrl(before);
      const newId = channelIdFromCanonical(canon);
      if (canon === before && newId === ch.id) continue;
      this.channels.delete(ch.id);
      ch.id = newId;
      ch.canonicalUrl = canon;
      ch.url = canon;
      ch.host = hostOf(canon) || ch.host;
      ch.path = pathDisplayOf(canon);
      const existing = this.channels.get(newId);
      if (existing) {
        for (const s of ch.sources) if (!existing.sources.some((x) => x.tweetId === s.tweetId)) existing.sources.push(s);
        existing.read = existing.read || ch.read;
        existing.tags = [...new Set([...(existing.tags || []), ...(ch.tags || [])])];
        existing.score = Math.max(existing.score || 0, ch.score || 0);
        if (ch.firstSeenAt && (!existing.firstSeenAt || ch.firstSeenAt < existing.firstSeenAt)) existing.firstSeenAt = ch.firstSeenAt;
        if (ch.lastSeenAt && (!existing.lastSeenAt || ch.lastSeenAt > existing.lastSeenAt)) existing.lastSeenAt = ch.lastSeenAt;
        merged++;
      } else {
        this.channels.set(newId, ch);
      }
      changed++;
    }
    // re-score with the current formula so 热度 means the same for old and new cards
    let rescored = 0;
    for (const ch of this.channels.values()) {
      const s = scoreText(ch.summary || '', this.cfg).score;
      if (typeof s === 'number' && s !== ch.score) {
        ch.score = s;
        rescored++;
      }
    }
    if (changed || rescored) {
      this.log?.info('store', '载入时规范化迁移', { migrated: changed, merged, rescored });
      this.saveSoon();
    }
    this._trimTweetFanout();
  }

  // Old ingests gave every link of a tweet its own card (one link-dump tweet made
  // 50). Keep the best MAX_LINKS_PER_TWEET per source tweet, archive the rest.
  _trimTweetFanout() {
    const byTweet = new Map();
    for (const ch of this.channels.values()) {
      const t = ch.sources?.[0]?.tweetId;
      if (!t) continue;
      if (!byTweet.has(t)) byTweet.set(t, []);
      byTweet.get(t).push(ch);
    }
    let dropped = 0;
    for (const group of byTweet.values()) {
      if (group.length <= MAX_LINKS_PER_TWEET) continue;
      group.sort(
        (a, b) =>
          Number(isSecondaryHost(a.host)) - Number(isSecondaryHost(b.host)) ||
          Number(!a.read) - Number(!b.read) ||
          String(a.firstSeenAt).localeCompare(String(b.firstSeenAt))
      );
      const keep = group[0];
      for (const ch of group.slice(MAX_LINKS_PER_TWEET)) {
        if (ch.canonicalUrl) mergeAltLinks(keep, [ch.canonicalUrl]);
        this.channels.delete(ch.id);
        this._archive(ch);
        dropped++;
      }
    }
    if (dropped) {
      this.log?.info('store', '单帖多链收敛', { dropped, keptAtMost: MAX_LINKS_PER_TWEET });
      this._rotateArchive();
      this.saveSoon();
    }
  }

  // a large store is rewritten less often: 6MB+ per write every few seconds adds
  // up; a crash only loses the newest cards, which the next round re-crawls
  _saveDelay() {
    return this.channels.size > 2000 ? 15000 : 2500;
  }

  saveSoon() {
    if (this._saveTimer) return;
    this._saveTimer = setTimeout(() => {
      this._saveTimer = null;
      this.flush();
    }, this._saveDelay());
  }

  _writeAtomic(file, data) {
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, data, { flush: true }); // fsync before rename: survives power loss
    fs.renameSync(tmp, file); // same-volume rename = all-or-nothing
  }

  flush() {
    if (this._saveTimer) { clearTimeout(this._saveTimer); this._saveTimer = null; }
    try {
      this._writeAtomic(path.join(this.dir, 'channels.json'), JSON.stringify({ version: 1, updatedAt: nowIso(), channels: [...this.channels.values()] }));
      this._writeAtomic(path.join(this.dir, 'state.json'), JSON.stringify(this.state, null, 1));
      this._writeAtomic(path.join(this.dir, 'seen.json'), JSON.stringify({ ids: this.seen }));
      this._saveRetries = 0;
    } catch (e) {
      this.log?.error('store', 'save failed', { err: String(e?.message || e) });
      // retry a couple of times for transient locks/disk-full, but stop when the
      // data dir itself is gone (e.g. tests / uninstalled folder)
      this._saveRetries = (this._saveRetries || 0) + 1;
      if (this._saveRetries <= 3 && fs.existsSync(this.dir)) this.saveSoon();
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

    const { score, hits, dealHits, weakHits, interestHits } = scoreText(tweet.text, this.cfg);
    // a strong deal word qualifies on its own; without one, weak words plus at
    // most 2 interest hits must reach weakDealMinScore — a single 免费 plus a
    // pile of interest words (a trending mirror, a repo list) no longer passes
    if (dealHits.length === 0 && weakHits.length + Math.min(interestHits.length, 2) < (this.cfg.weakDealMinScore ?? 5)) {
      st.rejected++;
      this.saveSoon();
      return { status: 'rejected', channels: [], score, hits };
    }

    const allLinks = externalLinks(tweet);
    if (!allLinks.length) {
      st.rejected++;
      this.saveSoon();
      return { status: 'rejected', channels: [], score, hits };
    }
    const links = pickTweetLinks(allLinks);
    // the other links of this tweet stay visible on the card instead of making
    // their own near-identical cards
    const altLinks = allLinks
      .filter((l) => !links.some((k) => k.canonical === l.canonical))
      .map((l) => l.canonical)
      .slice(0, 5);
    if (links.length < allLinks.length) {
      this.log?.info('store', '单帖链接截断', { tweetId: tweet.id, links: allLinks.length, kept: links.length, alts: altLinks.length });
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
        const isNewSource = !ch.sources.some((s) => s.tweetId === tweet.id);
        if (isNewSource) ch.sources.push(source);
        ch.lastSeenAt = nowIso();
        ch.score = Math.max(ch.score, score);
        for (const h of hits) if (!ch.tags.includes(h)) ch.tags.push(h);
        if (altLinks.length) mergeAltLinks(ch, altLinks);
        if (isNewSource) this.log?.info('store', '去重合并', { id, host: ch.host, tweetId: tweet.id, sources: ch.sources.length });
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
          altLinks,
          firstSeenAt: nowIso(),
          lastSeenAt: nowIso(),
        };
        this.channels.set(id, ch);
        this.log?.info('store', '新渠道', { id, host: ch.host, tweetId: tweet.id, score });
        channels.push(ch);
      }
    }
    this.evictIfNeeded();
    this.saveSoon();
    this._emit(channels.map((c) => c.id));
    return { status: createdIds.length ? 'new' : 'merged', channels, createdIds, score, hits };
  }

  evictIfNeeded() {
    const max = this.cfg.maxChannels ?? 20000;
    const ttlCutoff = Date.now() - (this.cfg.retentionDays ?? 2) * 86400000;
    const byAge = [...this.channels.values()].sort(
      (a, b) => new Date(a.lastSeenAt) - new Date(b.lastSeenAt) || new Date(a.firstSeenAt) - new Date(b.firstSeenAt)
    );
    const removed = [];
    const drop = (ch) => {
      this.channels.delete(ch.id);
      removed.push(ch.id);
      this._archive(ch);
    };
    let ttl = 0;
    for (const ch of byAge) {
      // oldest-first: once one channel is inside the window the rest are too
      if (!(Date.parse(ch.lastSeenAt || '') < ttlCutoff)) break;
      drop(ch);
      ttl++;
    }
    let cap = 0;
    for (const ch of byAge) {
      if (this.channels.size <= max) break;
      if (this.channels.has(ch.id)) {
        drop(ch);
        cap++;
      }
    }
    if (!removed.length) return;
    this.log?.info('store', '淘汰渠道', { ttl, cap, size: this.channels.size });
    this._rotateArchive();
    this._emitRemoved(removed);
  }

  _archive(ch) {
    try {
      const dir = path.join(this.dir, 'archive');
      fs.mkdirSync(dir, { recursive: true });
      fs.appendFileSync(path.join(dir, `${todayStr()}.jsonl`), JSON.stringify(ch) + '\n');
    } catch { /* archive is best effort */ }
  }

  _rotateArchive() {
    try {
      const dir = path.join(this.dir, 'archive');
      // keep archive bounded: only the 14 most recent day files
      const files = fs.readdirSync(dir).filter((f) => /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(f)).sort();
      while (files.length > 14) fs.unlinkSync(path.join(dir, files.shift()));
    } catch { /* best effort */ }
  }

  markRead(id, read = true) {
    const ch = this.channels.get(id);
    if (!ch) return false;
    ch.read = !!read;
    ch.readAt = read ? nowIso() : null;
    this.saveSoon();
    this._emit([id]);
    return true;
  }

  setLikeState(channelId, tweetId, likeState) {
    const ch = this.channels.get(channelId);
    if (!ch) return;
    ch.likeState = likeState;
    const src = ch.sources.find((s) => s.tweetId === tweetId);
    if (src) src.liked = likeState === 'liked';
    this.saveSoon();
    this._emit([channelId]);
  }

  recordLike({ tweetId, ok, channelId }) {
    const today = todayStr();
    const now = Date.now();
    this.state.lastLikeAt = now;
    const like = this.cfg.like || {};
    const min = (like.minIntervalSec ?? 60) * 1000;
    const max = (like.maxIntervalSec ?? 150) * 1000;
    this.state.nextLikeAt = now + min + Math.random() * Math.max(0, max - min);
    if (ok === true || ok === 'already') {
      const day = (this.state.likes[today] ||= { count: 0, ids: [] });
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
