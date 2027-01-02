<script setup>
import { reactive, ref, computed, onMounted, onBeforeUnmount, watch, nextTick } from 'vue';

const state = reactive({
  loaded: false,
  account: null,
  engine: {},
  stats: {},
  config: { like: {}, keywords: [], interests: [] },
  channels: [],
});
const logs = ref([]);
const tab = ref('all');
const sortBy = ref('new');
const query = ref('');
const activeTag = ref('');
const showSettings = ref(false);
const showLogs = ref(false);
const showAccount = ref(false);
const showArchive = ref(false);
const archive = ref({ total: 0, items: [] });
const toastText = ref('');
const newIds = reactive(new Set());
const expandedIds = reactive(new Set());
const shuttingDown = ref(false);
const logBox = ref(null);
const connected = ref(true);
const confirmShutdown = ref(false);
const confirmLogout = ref(false);
const drawerClose = ref(null);
const avatarFailed = ref(false);
const clampedIds = reactive(new Set());
let confirmShutdownTimer = null;
let confirmLogoutTimer = null;
let lastFocusEl = null;

const knownIds = new Set();
const channelIndex = new Map(); // id -> array index inside state.channels
let seenOnce = false;
let toastTimer = null;
let es = null;
const PAGE = 200;
const visibleLimit = ref(PAGE);

const settings = reactive({
  keywordsText: '',
  interestsText: '',
  likeEnabled: true,
  likeMin: 60,
  likeMax: 150,
  likeMaxPerDay: 150,
});

function toast(msg) {
  toastText.value = msg;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toastText.value = ''), 2200);
}

async function openArchive() {
  showArchive.value = true;
  try {
    const r = await fetch('/api/archive');
    const j = await r.json();
    archive.value = { total: j.total || 0, items: j.items || [] };
  } catch {
    toast('归档读取失败');
  }
}

function applyMeta(s) {
  if (s.engine) state.engine = s.engine;
  if (s.stats) state.stats = s.stats;
  if (s.config) state.config = s.config;
  if ('account' in s) state.account = s.account || null;
  state.loaded = true;
}

function applyState(s) {
  // full frame: meta + every channel
  applyMeta(s);
  state.channels = s.channels || [];
  channelIndex.clear();
  state.channels.forEach((ch, i) => channelIndex.set(ch.id, i));
  if (seenOnce) {
    for (const ch of state.channels) {
      if (!knownIds.has(ch.id)) {
        newIds.add(ch.id);
        setTimeout(() => newIds.delete(ch.id), 4000);
      }
    }
  }
  for (const ch of state.channels) knownIds.add(ch.id);
  seenOnce = true;
}

function upsertChannels(list) {
  if (!Array.isArray(list)) return;
  for (const ch of list) {
    const i = channelIndex.get(ch.id);
    if (i !== undefined) {
      state.channels[i] = ch;
    } else {
      state.channels.push(ch);
      channelIndex.set(ch.id, state.channels.length - 1);
      if (seenOnce && !knownIds.has(ch.id)) {
        newIds.add(ch.id);
        setTimeout(() => newIds.delete(ch.id), 4000);
      }
      knownIds.add(ch.id);
    }
  }
}

function removeChannels(ids) {
  if (!Array.isArray(ids) || !ids.length) return;
  const doomed = new Set(ids);
  for (const id of ids) {
    channelIndex.delete(id);
    knownIds.delete(id);
    newIds.delete(id);
  }
  const kept = state.channels.filter((c) => !doomed.has(c.id));
  if (kept.length !== state.channels.length) {
    state.channels = kept; // replaced wholesale → rebuild the id index
    channelIndex.clear();
    state.channels.forEach((ch, i) => channelIndex.set(ch.id, i));
  }
}

function connect() {
  es = new EventSource('/api/events');
  es.addEventListener('state', (e) => {
    try { applyState(JSON.parse(e.data)); } catch { /* ignore malformed frame */ }
  });
  es.addEventListener('meta', (e) => {
    try { applyMeta(JSON.parse(e.data)); } catch { /* ignore malformed frame */ }
  });
  es.addEventListener('channels', (e) => {
    try { upsertChannels(JSON.parse(e.data)); } catch { /* ignore malformed frame */ }
  });
  es.addEventListener('removed', (e) => {
    try { removeChannels(JSON.parse(e.data)); } catch { /* ignore malformed frame */ }
  });
  es.addEventListener('log', (e) => {
    try {
      logs.value.push(JSON.parse(e.data));
      if (logs.value.length > 600) logs.value.splice(0, logs.value.length - 600);
    } catch { /* ignore */ }
  });
  es.onerror = () => { connected.value = false; }; // EventSource keeps retrying on its own
  es.onopen = () => { connected.value = true; };
}

onMounted(async () => {
  try {
    const r = await fetch('/api/logs?limit=300');
    const j = await r.json();
    logs.value = j.lines || [];
  } catch { /* server might still be booting */ }
  connect();
  window.addEventListener('keydown', onKeydown);
});
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown);
  es?.close();
});

const statusKind = computed(() => {
  if (state.engine.needLogin) return 'login';
  if (state.engine.running) return 'running';
  return 'idle';
});
const statusText = computed(() => {
  if (state.engine.needLogin) return '等待登录';
  if (state.engine.running) {
    if (state.engine.phase === 'search' && state.engine.keyword) return `搜索 ${state.engine.keyword}`;
    if (state.engine.phase === 'like') return '点赞中';
    if (state.engine.phase === 'feed') return '刷推荐流';
    return '运行中';
  }
  return '已停止';
});

const channels = computed(() => {
  let list = state.channels;
  if (tab.value === 'unread') list = list.filter((c) => !c.read);
  if (tab.value === 'read') list = list.filter((c) => c.read);
  if (activeTag.value) list = list.filter((c) => (c.tags || []).includes(activeTag.value));
  const q = query.value.trim().toLowerCase();
  if (q) {
    list = list.filter((c) =>
      `${c.host} ${c.path || ''} ${c.summary || ''} ${(c.tags || []).join(' ')}`.toLowerCase().includes(q)
    );
  }
  // read cards keep their place and just dim (the tabs do the read/unread split)
  const byNew = (a, b) => new Date(b.firstSeenAt) - new Date(a.firstSeenAt);
  return [...list].sort(sortBy.value === 'hot' ? (a, b) => (b.score || 0) - (a.score || 0) || byNew(a, b) : byNew);
});

const visibleChannels = computed(() => channels.value.slice(0, visibleLimit.value));
watch([tab, query, activeTag, sortBy], () => { visibleLimit.value = PAGE; });

// 「展开全文」 only on cards whose summary is really clamped (measured, not guessed by length)
async function refreshClamped() {
  await nextTick();
  for (const el of document.querySelectorAll('.card .summary')) {
    const id = el.closest('[data-id]')?.getAttribute('data-id');
    if (!id || expandedIds.has(id)) continue;
    if (el.scrollHeight > el.clientHeight + 1) clampedIds.add(id);
    else clampedIds.delete(id);
  }
}
watch(visibleChannels, refreshClamped);

const drawerOpen = computed(() => showAccount.value || showSettings.value || showLogs.value || showArchive.value);
watch(showLogs, async (v) => {
  if (!v) return;
  await nextTick();
  if (logBox.value) logBox.value.scrollTop = logBox.value.scrollHeight; // open at the newest line
});
let avatarTimer = null;
watch(
  () => state.account?.avatar,
  (url) => {
    avatarFailed.value = false;
    clearTimeout(avatarTimer);
    if (!url) return;
    // X's image CDN can hang without erroring — fall back to the initial after 6s
    avatarTimer = setTimeout(() => {
      const img = document.querySelector('.account-chip img.account-avatar');
      if (!img || !img.complete || img.naturalWidth === 0) avatarFailed.value = true;
    }, 6000);
  },
  { immediate: true }
);

const allTags = computed(() => {
  const m = new Map();
  for (const c of state.channels) for (const t of c.tags || []) m.set(t, (m.get(t) || 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 16);
});

const unreadCount = computed(() => state.channels.filter((c) => !c.read).length);
const readCount = computed(() => state.channels.filter((c) => c.read).length);

async function post(url, body) {
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
}

async function control(action) {
  try {
    const j = await post('/api/control', { action });
    if (action === 'start') toast('已开始采集');
    if (action === 'stop') toast('已停止采集');
    if (action === 'export' && j.file) toast('已导出：' + j.file);
  } catch (e) {
    toast('操作失败：' + (e.message || '服务未响应'));
  }
}

async function markRead(ch, read = true) {
  if (ch.read === read) return;
  const prev = ch.read;
  ch.read = read;
  try {
    await post('/api/read', { id: ch.id, read });
  } catch {
    ch.read = prev; // server refused / unreachable — do not pretend it worked
    toast('标记失败，请检查金羊毛服务是否在运行');
  }
}

function openChannel(ch) {
  window.open(ch.url, '_blank', 'noopener');
  markRead(ch, true);
}

async function copyText(t) {
  try {
    await navigator.clipboard.writeText(t);
  } catch {
    const el = document.createElement('textarea');
    el.value = t;
    document.body.appendChild(el);
    el.select();
    document.execCommand('copy');
    el.remove();
  }
}

async function copyLink(ch) {
  await copyText(ch.url);
  toast('已复制链接');
  markRead(ch, true);
}

async function copySummary(ch) {
  const src = ch.sources?.[0] || {};
  const text = [
    `【金羊毛】${ch.host}${ch.path || ''}`,
    ch.summary || '',
    `链接: ${ch.url}`,
    `来源: @${src.handle || '未知'} ${src.tweetUrl || ''}`.trim(),
  ].join('\n');
  await copyText(text);
  toast('已复制摘要');
  markRead(ch, true);
}

function escHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
const summaryCache = new Map();
function summaryHtml(ch) {
  const key = ch.id + '|' + (ch.tags || []).join(',');
  const hit = summaryCache.get(key);
  if (hit !== undefined) return hit;
  const text = ch.summary || '';
  const terms = [...new Set(ch.tags || [])].filter((x) => x && x.length > 1).sort((a, b) => b.length - a.length).slice(0, 24);
  let out;
  if (!terms.length) {
    out = escHtml(text);
  } else {
    // single pass over the raw text: escape pieces, wrap matches — never re-scan inserted markup
    const re = new RegExp(terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'gi');
    let last = 0;
    out = '';
    let m;
    while ((m = re.exec(text))) {
      out += escHtml(text.slice(last, m.index)) + '<mark>' + escHtml(m[0]) + '</mark>';
      last = m.index + m[0].length;
      if (m[0].length === 0) re.lastIndex++;
    }
    out += escHtml(text.slice(last));
  }
  if (summaryCache.size > 800) summaryCache.clear();
  summaryCache.set(key, out);
  return out;
}

function timeAgo(iso) {
  const t = new Date(iso).getTime();
  if (!t) return '';
  const s = Math.max(0, Math.floor((Date.now() - t) / 1000));
  if (s < 60) return '刚刚';
  if (s < 3600) return `${Math.floor(s / 60)} 分钟前`;
  if (s < 86400) return `${Math.floor(s / 3600)} 小时前`;
  return `${Math.floor(s / 86400)} 天前`;
}

function logTime(iso) {
  const d = new Date(iso || 0);
  if (Number.isNaN(d.getTime())) return '';
  return d.toTimeString().slice(0, 8); // local hh:mm:ss
}

function viaLabel(via) {
  if (!via) return '';
  if (via === 'home') return '推荐流';
  if (via.startsWith('search:')) return `搜「${via.slice(7)}」`;
  return via;
}

function openSettings() {
  const c = state.config;
  settings.keywordsText = (c.keywords || []).join('\n');
  settings.interestsText = (c.interests || []).join('\n');
  settings.likeEnabled = c.like?.enabled !== false;
  settings.likeMin = c.like?.minIntervalSec ?? 60;
  settings.likeMax = c.like?.maxIntervalSec ?? 150;
  settings.likeMaxPerDay = c.like?.maxPerDay ?? 150;
  showSettings.value = true;
}

async function saveSettings() {
  const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d); // keep 0, only fall back on garbage
  try {
    await post('/api/config', {
      keywords: settings.keywordsText.split('\n').map((s) => s.trim()).filter(Boolean),
      interests: settings.interestsText.split('\n').map((s) => s.trim()).filter(Boolean),
      like: {
        enabled: settings.likeEnabled,
        minIntervalSec: num(settings.likeMin, 60),
        maxIntervalSec: num(settings.likeMax, 150),
        maxPerDay: num(settings.likeMaxPerDay, 150),
      },
    });
    toast('设置已保存');
    showSettings.value = false;
  } catch (e) {
    toast('保存失败：' + (e.message || '服务未响应'));
  }
}

async function shutdown() {
  if (shuttingDown.value) return;
  shuttingDown.value = true;
  try { await post('/api/control', { action: 'shutdown' }); } catch { /* process exits */ }
  es?.close();
  toast('金羊毛已退出，可以关闭此页面');
}

function clearFilters() {
  query.value = '';
  activeTag.value = '';
  tab.value = 'all';
}

function altLabel(u) {
  // host + short path, so several links on one host stay tellable apart
  try {
    const x = new URL(u);
    const s = x.hostname.replace(/^www\./, '') + (x.pathname === '/' ? '' : x.pathname) + (x.search || '');
    return s.length > 34 ? s.slice(0, 31) + '…' : s;
  } catch { return u; }
}

function confirmShutdownClick() {
  if (shuttingDown.value) return;
  if (!confirmShutdown.value) {
    confirmShutdown.value = true;
    clearTimeout(confirmShutdownTimer);
    confirmShutdownTimer = setTimeout(() => (confirmShutdown.value = false), 3000);
    return;
  }
  confirmShutdown.value = false;
  shutdown();
}

async function confirmLogoutClick() {
  if (!confirmLogout.value) {
    confirmLogout.value = true;
    clearTimeout(confirmLogoutTimer);
    confirmLogoutTimer = setTimeout(() => (confirmLogout.value = false), 3000);
    return;
  }
  confirmLogout.value = false;
  await control('logout');
}

// drawers behave as dialogs: Esc closes, focus enters on open and returns to the trigger
function onKeydown(e) {
  if (e.key !== 'Escape') return;
  if (showAccount.value) showAccount.value = false;
  else if (showSettings.value) showSettings.value = false;
  else if (showLogs.value) showLogs.value = false;
  else if (showArchive.value) showArchive.value = false;
}
watch([showAccount, showSettings, showLogs, showArchive], (now, prev) => {
  const openNow = now.some(Boolean);
  const openBefore = prev.some(Boolean);
  if (openNow && !openBefore) {
    lastFocusEl = document.activeElement;
    nextTick(() => drawerClose.value?.focus?.());
  } else if (!openNow && openBefore) {
    lastFocusEl?.focus?.();
    lastFocusEl = null;
  }
});

watch(
  () => logs.value.length,
  async () => {
    if (!showLogs.value) return;
    await nextTick();
    if (logBox.value) logBox.value.scrollTop = logBox.value.scrollHeight;
  }
);
</script>

<template>
  <header class="topbar" :inert="drawerOpen || undefined">
    <div class="topbar-inner">
      <a class="brand" href="/" aria-label="金羊毛">
        <svg viewBox="0 0 48 48" fill="none" aria-hidden="true">
          <defs>
            <linearGradient id="gfTop" x1="6" y1="6" x2="42" y2="42" gradientUnits="userSpaceOnUse">
              <stop offset="0" stop-color="#ffd76a" />
              <stop offset="1" stop-color="#e59a0e" />
            </linearGradient>
          </defs>
          <path
            d="M24 42C12.4 42 6 35 6 26.2 6 15.9 13.7 7.5 24 7.5c10.5 0 17.1 7.3 17.1 16.4 0 8.7-6.9 15.3-14.7 15.3-6.2 0-10.9-4.2-10.9-9.9 0-5.2 4.2-9 9.2-9 4.1 0 7.3 2.9 7.3 6.8 0 3.1-2.4 5.3-5.3 5.3-2.1 0-3.7-1.4-3.7-3.4 0-1.4 1-2.4 2.4-2.4"
            stroke="url(#gfTop)" stroke-width="3.4" stroke-linecap="round"
          />
        </svg>
        <span class="brand-text">
          <span class="brand-name">金羊毛</span>
          <span class="brand-sub">GoldenFleece</span>
        </span>
      </a>

      <span class="status-pill" :class="statusKind">
        <span class="dot"></span>{{ statusText }}
      </span>

      <span class="topbar-spacer"></span>

      <button class="account-chip" aria-label="账号管理" :title="state.account ? `${state.account.name} ${state.account.handle} — 账号管理` : '账号管理'" @click="showAccount = true">
        <img v-if="state.account?.avatar && !avatarFailed" class="account-avatar" :src="state.account.avatar" alt="" referrerpolicy="no-referrer" @error="avatarFailed = true" />
        <span v-else class="account-avatar account-avatar-fallback">{{ (state.account?.name || '?')[0] }}</span>
        <span class="account-chip-text">
          <span class="account-chip-name">{{ state.account?.name || '未登录' }}</span>
          <span v-if="state.account?.handle" class="account-chip-handle">{{ state.account.handle }}</span>
        </span>
      </button>

      <button
        v-if="!state.engine.running"
        class="btn btn-gold"
        @click="control('start')"
        title="启动采集"
      >
        <svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z" /></svg>开始采集
      </button>
      <button v-else class="btn btn-danger" @click="control('stop')" title="停止采集">
        <svg viewBox="0 0 24 24" fill="currentColor"><path d="M6 6h12v12H6z" /></svg>停止采集
      </button>

      <button class="icon-btn" title="设置" @click="openSettings">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1.03-1.56 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 1 1 0-4h.09a1.7 1.7 0 0 0 1.56-1.03 1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34h.01a1.7 1.7 0 0 0 1.02-1.56V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1.03 1.56 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87v.01a1.7 1.7 0 0 0 1.56 1.02H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.56 1.03z" />
        </svg>
      </button>
      <button class="icon-btn" title="已归档" @click="openArchive">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
          <rect x="3" y="4" width="18" height="4" rx="1" /><path d="M5 8v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8" /><line x1="10" y1="12" x2="14" y2="12" />
        </svg>
      </button>
      <button class="icon-btn" title="日志" @click="showLogs = true">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
          <polyline points="4 17 10 11 4 5" /><line x1="12" y1="19" x2="20" y2="19" />
        </svg>
      </button>
    </div>
  </header>

  <main :inert="drawerOpen || undefined">
    <h1 class="sr-only">金羊毛 GoldenFleece — X 羊毛雷达看板</h1>
    <div class="statsbar">
      <span class="stat-chip gold">今日点赞 <b>{{ state.stats.likesToday ?? 0 }}</b>/{{ state.config.like?.maxPerDay ?? 150 }}</span>
      <span class="stat-chip">已扫推文 <b>{{ state.stats.tweetsScanned ?? 0 }}</b></span>
      <span class="stat-chip">渠道 <b>{{ state.stats.channels ?? 0 }}</b></span>
      <span class="stat-chip">未读 <b>{{ unreadCount }}</b></span>
      <span v-if="state.engine.likeQueue" class="stat-chip" title="已入点赞队列、等待节流窗口的候选数">待点赞 <b>{{ state.engine.likeQueue }}</b></span>
    </div>

    <div v-if="state.engine.needLogin" class="banner">
      <span class="grow">尚未登录 X。点右侧按钮弹出 Chrome 登录窗口，在那里登录一次（可用 Google 一键登录），登录后会自动开始采集。</span>
      <button class="btn btn-gold" @click="control('show')">打开登录窗口</button>
    </div>
    <div v-else-if="state.engine.lastError" class="banner">
      <span class="grow" :title="state.engine.lastError">最近一轮抓取出错，约 15 秒后自动重试（详情见日志抽屉）。</span>
      <button class="btn btn-ghost" @click="control('start')">重试</button>
    </div>
    <div v-if="!connected" class="banner" role="status">
      <span class="grow">与本地服务的连接已断开，正在重试…（页面数据可能已停止更新）</span>
    </div>

    <div class="filters">
      <div class="tabs" role="tablist" aria-label="渠道筛选">
        <button class="tab" role="tab" :aria-selected="tab === 'all'" :class="{ active: tab === 'all' }" @click="tab = 'all'">全部<span class="cnt">{{ state.channels.length }}</span></button>
        <button class="tab" role="tab" :aria-selected="tab === 'unread'" :class="{ active: tab === 'unread' }" @click="tab = 'unread'">未读<span class="cnt">{{ unreadCount }}</span></button>
        <button class="tab" role="tab" :aria-selected="tab === 'read'" :class="{ active: tab === 'read' }" @click="tab = 'read'">已读<span class="cnt">{{ readCount }}</span></button>
      </div>
      <label class="searchbox">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7" /><line x1="21" y1="21" x2="16.5" y2="16.5" /></svg>
        <input v-model="query" type="search" placeholder="搜域名 / 摘要 / 关键词…" />
      </label>
      <select v-model="sortBy" class="sortbox" aria-label="排序方式">
        <option value="new">最新</option>
        <option value="hot">热度</option>
      </select>
    </div>

    <div v-if="allTags.length" class="chips">
      <button class="chip" :class="{ active: !activeTag }" @click="activeTag = ''">全部标签</button>
      <button
        v-for="[tag, n] in allTags"
        :key="tag"
        class="chip"
        :class="{ active: activeTag === tag }"
        @click="activeTag = activeTag === tag ? '' : tag"
      >{{ tag }} · {{ n }}</button>
    </div>

    <template v-if="state.loaded && channels.length">
      <div class="card-list">
        <article
          v-for="ch in visibleChannels"
          :key="ch.id"
          :data-id="ch.id"
          class="card"
          :class="{ read: ch.read, 'is-new': newIds.has(ch.id) }"
        >
          <div class="card-head">
            <div class="host-badge" aria-hidden="true">{{ (ch.host || '?')[0] }}</div>
            <div class="host-info">
              <div class="host-line">
                <span class="host-name">{{ ch.host }}</span>
                <span class="host-path">{{ ch.path }}</span>
              </div>
            </div>
            <div class="card-meta-right">
              <span v-if="ch.likeState === 'liked'" class="like-badge" title="已自动点赞">♥ 已赞</span>
              <span v-else-if="ch.likeState === 'pending'" class="pending-badge" title="已入点赞队列，等待节流窗口">待赞</span>
              <span v-if="ch.read" class="read-badge">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12" /></svg>已看
              </span>
              <span class="score" title="热度 = 强羊毛词×2 + 弱词/兴趣词×1；强词命中或总分 ≥5 才收录" :aria-label="`热度 ${ch.score} 分`">热度 {{ ch.score }}</span>
            </div>
          </div>

          <p class="summary" :class="{ expanded: expandedIds.has(ch.id) }" v-html="summaryHtml(ch)"></p>
          <button
            v-if="expandedIds.has(ch.id) || clampedIds.has(ch.id)"
            class="expand-btn"
            @click="expandedIds.has(ch.id) ? expandedIds.delete(ch.id) : expandedIds.add(ch.id)"
          >{{ expandedIds.has(ch.id) ? '收起' : '展开全文' }}</button>

          <div class="tags">
            <span v-for="tag in ch.tags" :key="tag" class="tag">{{ tag }}</span>
          </div>

          <div v-if="ch.altLinks?.length" class="alt-links">
            <span class="alt-label" title="同一条推文里的其它外链">同帖链接</span>
            <a v-for="u in ch.altLinks" :key="u" :href="u" :title="u" target="_blank" rel="noopener noreferrer">{{ altLabel(u) }}</a>
          </div>

          <div class="card-foot">
            <div class="src">
              <span v-if="ch.sources?.[0]">@{{ ch.sources[0].handle || '未知' }} · {{ viaLabel(ch.sources[0].via) }} · {{ timeAgo(ch.firstSeenAt) }}</span>
              <span v-if="(ch.sources || []).length > 1" class="tag" :title="ch.sources.map(s => s.tweetUrl).join('\n')">另有 {{ ch.sources.length - 1 }} 条来源</span>
              <a v-if="ch.sources?.[0]?.tweetUrl" :href="ch.sources[0].tweetUrl" target="_blank" rel="noopener noreferrer">原帖 ↗</a>
            </div>
            <span class="spacer"></span>
            <div class="actions">
              <button class="act primary" @click="openChannel(ch)">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" /><polyline points="15 3 21 3 21 9" /><line x1="10" y1="14" x2="21" y2="3" /></svg>
                打开官网
              </button>
              <button class="act" @click="copyLink(ch)">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></svg>
                复制链接
              </button>
              <button class="act" @click="copySummary(ch)">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14 2 14 8 20 8" /><line x1="16" y1="13" x2="8" y2="13" /><line x1="16" y1="17" x2="8" y2="17" /></svg>
                复制摘要
              </button>
              <button class="act dim" :title="ch.read ? '标为未读' : '标为已读'" @click="markRead(ch, !ch.read)">
                {{ ch.read ? '标未读' : '标已读' }}
              </button>
            </div>
          </div>
        </article>
      </div>
      <div v-if="channels.length > visibleLimit" class="load-more">
        <button class="btn btn-ghost" @click="visibleLimit += PAGE">
          显示更多（还有 {{ channels.length - visibleLimit }} 条）
        </button>
      </div>
    </template>

    <template v-else-if="state.loaded">
      <div v-if="!state.channels.length" class="empty">
        <h3>还没有羊毛渠道</h3>
        <p v-if="!state.engine.running">点击右上角「开始采集」。</p>
        <p v-else>引擎正在跑，抓到第一条羊毛帖后这里就会冒出来。</p>
        <div class="steps">
          <template v-if="state.engine.needLogin">
            1. 点上方横幅里的「打开登录窗口」，在弹出的 Chrome 窗口里登录一次 X<br />
            2. 登录后会自动开始采集<br />
            3. 回来等着——刷「为你推荐」+ 轮搜关键词 + 自动点赞都在后台跑
          </template>
          <template v-else>
            1. 点「开始采集」，会弹出一个专用 Chrome 窗口<br />
            2. 第一次使用：在那个窗口里登录一次 X（下次不用再登）<br />
            3. 回来等着——刷「为你推荐」+ 轮搜关键词 + 自动点赞都在后台跑
          </template>
        </div>
      </div>
      <div v-else class="empty">
        <h3>没有匹配的渠道</h3>
        <p>当前筛选下没有结果{{ query.trim() ? `（搜索「${query.trim()}」）` : '' }}。库里还有 {{ state.channels.length }} 条渠道。</p>
        <button class="btn btn-ghost" @click="clearFilters">清空筛选</button>
      </div>
    </template>

    <div v-else class="empty"><p>正在连接金羊毛服务…</p></div>
  </main>

  <!-- account drawer -->
  <template v-if="showAccount">
    <div class="overlay" @click="showAccount = false"></div>
    <aside class="drawer" aria-label="账号管理" role="dialog" aria-modal="true">
      <div class="drawer-head">
        <h2>账号管理</h2>
        <button class="icon-btn" ref="drawerClose" @click="showAccount = false" title="关闭">✕</button>
      </div>
      <div class="drawer-body">
        <div class="account-hero">
          <img v-if="state.account?.avatar && !avatarFailed" class="account-hero-avatar" :src="state.account.avatar" alt="" referrerpolicy="no-referrer" @error="avatarFailed = true" />
          <div v-else class="account-hero-avatar account-hero-fallback">{{ (state.account?.name || '?')[0] }}</div>
          <div class="account-hero-info">
            <div class="account-hero-name">{{ state.account?.name || (state.engine.needLogin ? '尚未登录' : '未识别到账号') }}</div>
            <div v-if="state.account?.handle" class="account-hero-handle">{{ state.account.handle }}</div>
          </div>
          <span class="status-pill" :class="statusKind" style="flex: none">
            <span class="dot"></span>{{ state.engine.needLogin ? '未登录' : '已登录' }}
          </span>
        </div>

        <div class="kv">
          <div class="kv-row"><span>账号</span><b>{{ state.account?.handle || '—' }}</b></div>
          <div class="kv-row"><span>昵称</span><b>{{ state.account?.name || '—' }}</b></div>
          <div class="kv-row"><span>登录态</span><b>{{ state.engine.needLogin ? '等待登录' : '有效' }} · 存在本机专用 Chrome 配置</b></div>
          <div class="kv-row"><span>浏览器</span><b>{{ state.engine.browser?.mode === 'attached' ? '已接管调试端口 ' + state.engine.browser?.attachedPort : '托管专用配置 Chrome' }}</b></div>
          <div class="kv-row"><span>Chrome 进程</span><b>{{ state.engine.browser?.chromeProcesses ?? '—' }}</b></div>
          <div class="kv-row"><span>识别时间</span><b>{{ state.account?.capturedAt ? state.account.capturedAt.replace('T', ' ').slice(0, 19) : '—' }}</b></div>
          <div class="kv-row"><span>今日点赞</span><b>{{ state.stats.likesToday ?? 0 }} / {{ state.config.like?.maxPerDay ?? 150 }}</b></div>
        </div>

        <div class="drawer-actions">
          <button class="btn btn-gold" @click="control('show')">打开登录窗口</button>
          <button class="btn btn-danger" @click="confirmLogoutClick">{{ confirmLogout ? '再点一次确认退出登录' : '退出 X 登录' }}</button>
        </div>
        <p class="hint" style="margin-top: 14px">
          金羊毛不保存你的 X 密码；登录态只存在本机 <code>chrome-profile/</code> 的专用 Chrome 配置里。
          「退出 X 登录」会清掉该配置的 Cookie 并回到等待登录状态。
        </p>
      </div>
    </aside>
  </template>

  <!-- settings drawer -->
  <template v-if="showSettings">
    <div class="overlay" @click="showSettings = false"></div>
    <aside class="drawer" aria-label="设置" role="dialog" aria-modal="true">
      <div class="drawer-head">
        <h2>设置</h2>
        <button class="icon-btn" ref="drawerClose" @click="showSettings = false" title="关闭">✕</button>
      </div>
      <div class="drawer-body">
        <div class="field">
          <label>轮搜关键词（每行一个）</label>
          <textarea v-model="settings.keywordsText" placeholder="羊毛&#10;免费 API&#10;DeepSeek 免费"></textarea>
          <div class="hint">引擎会轮流用这些词去搜 X 的最新/热门帖子，并给命中的新渠道点赞。</div>
        </div>
        <div class="field">
          <label>兴趣词（每行一个，用于打分加权）</label>
          <textarea v-model="settings.interestsText" placeholder="api&#10;token&#10;deepseek"></textarea>
          <div class="hint">出现在推文里加分；羊毛判定 = 羊毛词×2 + 兴趣词×1 ≥ 阈值。</div>
        </div>
        <div class="field">
          <label>自动点赞</label>
          <div class="checkline">
            <input id="likeOn" v-model="settings.likeEnabled" type="checkbox" />
            <label for="likeOn" style="margin: 0; color: var(--text); font-size: 13.5px">只给「新渠道 + 命中羊毛」的帖子点赞，用来养「为你推荐」算法</label>
          </div>
          <div class="row2">
            <div>
              <label>最小间隔（秒）</label>
              <input v-model.number="settings.likeMin" type="number" min="15" max="3600" />
            </div>
            <div>
              <label>最大间隔（秒）</label>
              <input v-model.number="settings.likeMax" type="number" min="15" max="7200" />
            </div>
          </div>
          <div style="margin-top: 10px">
            <label>每日点赞上限</label>
            <input v-model.number="settings.likeMaxPerDay" type="number" min="0" max="1000" />
          </div>
        </div>
        <div class="drawer-actions">
          <button class="btn btn-gold" @click="saveSettings">保存设置</button>
          <button class="btn btn-ghost" @click="control('show')">打开登录窗口</button>
        </div>
        <div class="drawer-actions" style="margin-top: 20px">
          <a class="btn btn-ghost" href="/api/export" target="_blank" rel="noopener">下载 HTML 快照</a>
          <button class="btn btn-danger" :disabled="shuttingDown" @click="confirmShutdownClick">{{ confirmShutdown ? '再点一次确认退出' : '退出程序' }}</button>
        </div>
      </div>
    </aside>
  </template>

  <!-- logs drawer -->
  <template v-if="showLogs">
    <div class="overlay" @click="showLogs = false"></div>
    <aside class="drawer" aria-label="日志" role="dialog" aria-modal="true">
      <div class="drawer-head">
        <h2>运行日志</h2>
        <button class="icon-btn" ref="drawerClose" @click="showLogs = false" title="关闭">✕</button>
      </div>
      <div ref="logBox" class="drawer-body logbox">
        <div v-for="(l, i) in logs" :key="(l.t || '') + '|' + (l.tag || '') + '|' + i" class="logline" :class="l.level">
          <span class="t">{{ logTime(l.t) }}</span>
          <span class="tag">[{{ l.tag }}]</span> {{ l.message }}
          <span v-if="l.err || l.why || l.kw || l.id" class="t">{{ l.err || l.why || l.kw || l.id }}</span>
        </div>
        <div v-if="!logs.length" class="t">暂无日志</div>
      </div>
    </aside>
  </template>

  <!-- archive drawer -->
  <template v-if="showArchive">
    <div class="overlay" @click="showArchive = false"></div>
    <aside class="drawer" aria-label="已归档" role="dialog" aria-modal="true">
      <div class="drawer-head">
        <h2>已归档 <span class="t">（共 {{ archive.total }} 条 · 显示最近 {{ archive.items.length }} 条）</span></h2>
        <button class="icon-btn" ref="drawerClose" @click="showArchive = false" title="关闭">✕</button>
      </div>
      <div class="drawer-body">
        <div v-for="(it, i) in archive.items" :key="it.url + '|' + i" class="arch-item">
          <a :href="it.url" target="_blank" rel="noopener noreferrer" class="arch-link">{{ it.host }}{{ it.path }}</a>
          <p class="arch-sum">{{ it.summary }}</p>
          <span class="t">{{ timeAgo(it.firstSeenAt) }}</span>
        </div>
        <div v-if="!archive.items.length" class="t">暂无归档。渠道超过 {{ state.config.retentionDays ?? 2 }} 天未再出现（或超出容量上限）后会移到这里，保留 14 天。</div>
      </div>
    </aside>
  </template>

  <transition name="fade">
    <div v-if="toastText" class="toast" role="status" aria-live="polite">{{ toastText }}</div>
  </transition>
</template>
