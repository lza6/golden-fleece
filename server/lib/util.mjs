export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function rand(min, max) {
  return min + Math.random() * (max - min);
}

export function todayStr(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function nowIso() {
  return new Date().toISOString();
}

export function clampStr(s, max) {
  s = String(s ?? '');
  if (s.length <= max) return s;
  // count code points so an emoji (surrogate pair) is never cut in half
  const chars = Array.from(s);
  return chars.length > max ? chars.slice(0, max - 1).join('') + '…' : s;
}

export function timeAgo(iso, now = Date.now()) {
  const t = new Date(iso).getTime();
  if (!t) return '';
  const s = Math.max(0, Math.floor((now - t) / 1000));
  if (s < 60) return `${s} 秒前`;
  if (s < 3600) return `${Math.floor(s / 60)} 分钟前`;
  if (s < 86400) return `${Math.floor(s / 3600)} 小时前`;
  return `${Math.floor(s / 86400)} 天前`;
}
