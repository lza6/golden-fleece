import fs from 'node:fs';
import path from 'node:path';

const SENSITIVE_KEY = /cookie|token|auth|secret|password/i;

function redact(fields) {
  if (!fields) return fields;
  const out = {};
  for (const [k, v] of Object.entries(fields)) {
    out[k] = SENSITIVE_KEY.test(k) ? '***' : v;
  }
  return out;
}

export class Logger {
  constructor(dir, { keepDays = 7, ringSize = 800 } = {}) {
    this.dir = dir;
    this.keepDays = keepDays;
    this.ringSize = ringSize;
    this.ring = [];
    this.subs = new Set();
    fs.mkdirSync(dir, { recursive: true });
    this.cleanup();
  }

  _day(date = new Date()) {
    return `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}${String(date.getDate()).padStart(2, '0')}`;
  }

  _fileFor(date) {
    const base = path.join(this.dir, `app-${this._day(date)}`);
    let file = `${base}.log`;
    let n = 2;
    // rotate within the day when a file gets big
    while (fs.existsSync(file) && fs.statSync(file).size > 20 * 1024 * 1024) {
      file = `${base}-${n++}.log`;
    }
    return file;
  }

  cleanup() {
    try {
      const cutoff = Date.now() - this.keepDays * 86400 * 1000;
      for (const f of fs.readdirSync(this.dir)) {
        if (!/^app-\d{8}(-\d+)?\.log$/.test(f)) continue;
        const p = path.join(this.dir, f);
        if (fs.statSync(p).mtimeMs < cutoff) fs.unlinkSync(p);
      }
    } catch {
      /* best effort */
    }
  }

  log(level, tag, message, fields) {
    const safe = redact(fields);
    const line = JSON.stringify({
      t: new Date().toISOString(),
      level,
      tag,
      message,
      ...(safe || {}),
    });
    this.ring.push(line);
    if (this.ring.length > this.ringSize) this.ring.splice(0, this.ring.length - this.ringSize);
    try {
      fs.appendFileSync(this._fileFor(new Date()), line + '\n');
    } catch {
      /* disk issue: keep going, ring still has it */
    }
    for (const fn of this.subs) {
      try {
        fn(line);
      } catch {
        /* ignore subscriber errors */
      }
    }
  }

  info(tag, message, fields) { this.log('info', tag, message, fields); }
  warn(tag, message, fields) { this.log('warn', tag, message, fields); }
  error(tag, message, fields) { this.log('error', tag, message, fields); }

  subscribe(fn) {
    this.subs.add(fn);
    return () => this.subs.delete(fn);
  }

  tail(limit = 300) {
    return this.ring.slice(-limit);
  }
}
