import { timeAgo } from './util.mjs';

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// A single self-contained HTML snapshot (no network needed) of the dashboard data.
export function renderSnapshot(channels, { generatedAt = new Date().toISOString() } = {}) {
  const cards = channels
    .map((ch) => {
      const src = ch.sources?.[0] || {};
      return `<article class="card ${ch.read ? 'read' : ''}">
  <div class="head"><span class="host">${esc(ch.host)}</span><span class="path">${esc(ch.path || '')}</span><span class="score">${Number(ch.score) || 0}</span></div>
  <p class="summary">${esc(ch.summary || '')}</p>
  <div class="meta">@${esc(src.handle || '')} · ${esc(ch.read ? '已看' : '未看')} · ${esc(timeAgo(ch.firstSeenAt, new Date(generatedAt).getTime()))} · <a href="${esc(ch.url)}" target="_blank" rel="noopener noreferrer">${esc(ch.url)}</a></div>
</article>`;
    })
    .join('\n');

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>金羊毛 · 看板快照 ${esc(generatedAt.slice(0, 10))}</title>
<style>
  :root { --bg:#0b0c0e; --panel:#141518; --border:#24262c; --text:#e8e6e3; --muted:#9a968e; --gold:#f0b429; }
  * { box-sizing: border-box; }
  body { margin:0; background:var(--bg); color:var(--text); font: 15px/1.6 system-ui,-apple-system,"PingFang SC","Microsoft YaHei",sans-serif; }
  main { max-width: 860px; margin: 0 auto; padding: 32px 16px 64px; }
  h1 { font-size: 22px; margin: 0 0 4px; } h1 em { color: var(--gold); font-style: normal; }
  .sub { color: var(--muted); font-size: 13px; margin-bottom: 24px; }
  .card { background: var(--panel); border:1px solid var(--border); border-radius: 12px; padding: 14px 16px; margin-bottom: 12px; }
  .card.read { opacity: .55; }
  .head { display:flex; align-items:baseline; gap:8px; }
  .host { font-weight: 650; color: var(--gold); }
  .path { color: var(--muted); font-size: 12px; overflow-wrap:anywhere; flex:1; }
  .score { font-size: 12px; color: var(--muted); }
  .summary { white-space: pre-wrap; margin: 8px 0; }
  .meta { font-size: 12px; color: var(--muted); overflow-wrap:anywhere; }
  .meta a { color: #7ab8ff; }
</style>
</head>
<body>
<main>
  <h1><em>金羊毛</em> · 看板快照</h1>
  <div class="sub">生成于 ${esc(generatedAt)} · 共 ${channels.length} 个渠道 · 离线静态快照</div>
  ${cards || '<p class="sub">还没有渠道数据。</p>'}
</main>
</body>
</html>`;
}
