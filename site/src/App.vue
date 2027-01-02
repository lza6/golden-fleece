<script setup>
import { onMounted, onBeforeUnmount, ref } from 'vue';

const canvasRef = ref(null);
let cleanup = null;

onMounted(async () => {
  try {
    const mod = await import('./three-hero.js');
    cleanup = mod.start(canvasRef.value);
  } catch { /* no webgl: static hero */ }
});
onBeforeUnmount(() => { if (cleanup) cleanup(); });

const features = [
  { icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><line x1="12" y1="12" x2="19" y2="5"/></svg>', title: '推荐流 7×24 扫描', text: '用你本机登录态刷「为你推荐」，被动截获 X 自己的 GraphQL 响应，原文、链接、作者、时间一次拿全。' },
  { icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.5" y2="16.5"/></svg>', title: '关键词轮搜裂变', text: 'VPS、DeepSeek、免费 API……看板里随手改关键词清单，引擎带着你的登录态轮流搜最新/热门帖。' },
  { icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2 2 7l10 5 10-5-10-5z"/><path d="M2 17l10 5 10-5"/><path d="M2 12l10 5 10-5"/></svg>', title: '规范化去重', text: 'URL 规范化（utm 参数、www、尾斜杠、跳转包装）后哈希为主键：同一渠道永远只有一张卡，多帖来源合并展示。' },
  { icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.6l-1-1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 21.2l7.8-7.8 1-1a5.5 5.5 0 0 0 0-7.8z"/></svg>', title: '节制点赞养算法', text: '只给「新渠道 + 命中羊毛」的帖子点赞，60–150 秒随机间隔、每日上限 150、夜间 00–07 点静默，给推荐算法喂信号又不像机器人。' },
  { icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>', title: '一键复制 · 已读变色', text: '打开官网 / 复制链接 / 复制摘要，一条龙；看过的卡片留在原位变暗并加「已看」徽标，列表不跳位。' },
  { icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>', title: '全程本机', text: '127.0.0.1 本地看板、无遥测无上报；登录态只存在本机专用 Chrome 配置里，程序不保存你的密码。' },
];

const steps = [
  { n: '01', title: '双击启动', text: '双击「金羊毛.vbs」无窗口拉起后台。缺 Node 自动下载便携版到 runtime/，缺依赖自动安装。' },
  { n: '02', title: '登录一次 X', text: '看板会提示打开一个专用 Chrome 窗口，在里面登录一次 X（账号密码或 Google 均可），登录态长期保留。' },
  { n: '03', title: '自动采集', text: '刷推荐流 → 轮搜关键词 → 识别羊毛贴 → 提链接去重 → 新渠道入点赞队列，全部在后台静默进行。' },
  { n: '04', title: '看板收割', text: '渠道卡实时冒出来：羊毛摘要、来源原帖、热度分。点「打开官网」或「复制链接」就去领。' },
];

const faqs = [
  { q: '它会把我的账号密码上传吗？', a: '不会。金羊毛不接触你的密码：登录发生在你自己屏幕上的专用 Chrome 窗口里，登录态只保存在本机 chrome-profile/ 目录。程序全程只访问 127.0.0.1。' },
  { q: '为什么不用 X 官方 API？', a: 'X API 的免费档读量极小，而且拿不到「为你推荐」算法流。本程序被动读取你登录后站点自己调用的 GraphQL 响应，不伪造请求签名，也不调用任何私有接口的写操作（点赞除外，且受节流约束）。' },
  { q: '自动点赞会不会把号弄封？', a: '默认只赞「新渠道 + 命中羊毛」的帖子，最小间隔 60 秒、每日上限 150 条，夜间 00–07 点静默（候选留到次日），可在看板设置里调低或关闭。它模拟的是正常用户刷帖时随手点赞的节奏。' },
  { q: '数据存在哪？会上传吗？', a: '一切都在本机：data/channels.json、data/state.json、logs/。存储有界：渠道按 TTL 保留（2 天未再出现即归档，归档保留 14 天，硬上限 20000 条）、日志按天保留 7 天；没有遥测，没有外部上报。' },
  { q: '为什么登录态复制不过来？', a: 'Chrome 127+ 的 cookie 使用 app-bound 加密（v20），换个配置目录就无法解密——这是 Chrome 的安全设计。所以首次需要在专用窗口登录一次，之后长期免登录。' },
  { q: '支持 macOS / Linux 吗？', a: '当前版本聚焦 Windows 10/11。核心引擎是跨平台的 Node 代码，欢迎 PR 补充其他平台的启动器。' },
];

const quickstart = `git clone https://github.com/lza6/golden-fleece.git
cd golden-fleece
# 方式一：双击「金羊毛.vbs」（静默后台 + 自动装依赖）
# 方式二：命令行
npm install
npm start          # 看板 http://127.0.0.1:43110`;

function scrollTo(id) {
  if (typeof document !== 'undefined') document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
}
</script>

<template>
  <div class="page">
    <header class="nav">
      <div class="nav-inner">
        <a class="logo" href="#top">
          <svg viewBox="0 0 48 48" fill="none" aria-hidden="true">
            <defs>
              <linearGradient id="gfSite" x1="6" y1="6" x2="42" y2="42" gradientUnits="userSpaceOnUse">
                <stop offset="0" stop-color="#ffd76a" />
                <stop offset="1" stop-color="#e59a0e" />
              </linearGradient>
            </defs>
            <path d="M24 42C12.4 42 6 35 6 26.2 6 15.9 13.7 7.5 24 7.5c10.5 0 17.1 7.3 17.1 16.4 0 8.7-6.9 15.3-14.7 15.3-6.2 0-10.9-4.2-10.9-9.9 0-5.2 4.2-9 9.2-9 4.1 0 7.3 2.9 7.3 6.8 0 3.1-2.4 5.3-5.3 5.3-2.1 0-3.7-1.4-3.7-3.4 0-1.4 1-2.4 2.4-2.4" stroke="url(#gfSite)" stroke-width="3.4" stroke-linecap="round" />
          </svg>
          <span class="logo-name">金羊毛</span>
          <span class="logo-sub">GOLDENFLEECE</span>
        </a>
        <nav class="nav-links">
          <a href="#features">功能</a>
          <a href="#how">怎么用</a>
          <a href="#quickstart">快速开始</a>
          <a href="#faq">FAQ</a>
          <a class="nav-gh" href="https://github.com/lza6/golden-fleece" rel="noopener">GitHub ↗</a>
        </nav>
      </div>
    </header>

    <section id="top" class="hero">
      <canvas ref="canvasRef" class="hero-canvas" aria-hidden="true"></canvas>
      <div class="hero-inner">
        <div class="hero-badge">开源 · MIT · 本机运行</div>
        <h1>薅遍 X 上的羊毛<br /><span class="gold">一条不漏</span></h1>
        <p class="hero-sub">
          金羊毛（GoldenFleece）是你电脑上的羊毛雷达：后台 7×24 刷「为你推荐」并轮搜关键词，
          自动识别羊毛帖、提取官网链接、规范化去重，实时渲染成看板；还会以节制的节奏
          给新渠道点赞，让推荐算法越刷越懂你。
        </p>
        <div class="hero-cta">
          <a class="btn-gold" href="https://github.com/lza6/golden-fleece" rel="noopener">GitHub 仓库</a>
          <a class="btn-ghost" href="#quickstart" @click.prevent="scrollTo('quickstart')">快速开始</a>
        </div>
        <div class="hero-points">
          <span>零 API Key</span><span>专用 Chrome 登录一次</span><span>127.0.0.1 本地看板</span><span>去重准确</span>
        </div>
      </div>
    </section>

    <section id="features" class="section">
      <h2 class="section-title">它替你干了什么</h2>
      <p class="section-sub">「为你推荐」里藏着免费 AI 额度、学生计划、云服务试用和一堆冷门羊毛——金羊毛把它们变成一张可以逐个勾销的清单。</p>
      <div class="grid">
        <div v-for="f in features" :key="f.title" class="card">
          <div class="card-icon" aria-hidden="true" v-html="f.icon"></div>
          <h3>{{ f.title }}</h3>
          <p>{{ f.text }}</p>
        </div>
      </div>
    </section>

    <section id="how" class="section">
      <h2 class="section-title">四步开薅</h2>
      <div class="steps">
        <div v-for="s in steps" :key="s.n" class="step">
          <div class="step-n">{{ s.n }}</div>
          <h3>{{ s.title }}</h3>
          <p>{{ s.text }}</p>
        </div>
      </div>
    </section>

    <section class="section shot-section">
      <h2 class="section-title">看板实拍</h2>
      <p class="section-sub">深色金色主题、实时刷新：渠道卡、羊毛摘要（关键词高亮）、来源原帖、热度分、一键复制、已读变色、账号管理。</p>
      <img class="shot" :src="'./screenshot.png'" alt="金羊毛看板截图：渠道卡片、羊毛摘要与一键复制按钮" loading="lazy" />
    </section>

    <section id="quickstart" class="section">
      <h2 class="section-title">两分钟上手</h2>
      <pre class="codeblock"><code>{{ quickstart }}</code></pre>
      <p class="section-sub">
        启动器会自动检测 Node（≥20）与系统 Chrome，缺 Node 时下载便携版到 <code>runtime/node</code> 隔离环境；
        首次使用在专用 Chrome 窗口登录一次 X 即可。想开机自启：双击 <code>安装开机自启.vbs</code>。
      </p>
    </section>

    <section id="faq" class="section">
      <h2 class="section-title">常见问题</h2>
      <div class="faq">
        <details v-for="item in faqs" :key="item.q">
          <summary>{{ item.q }}</summary>
          <p>{{ item.a }}</p>
        </details>
      </div>
    </section>

    <footer class="footer">
      <div>金羊毛 GoldenFleece · MIT License · <a href="https://github.com/lza6/golden-fleece" rel="noopener">github.com/lza6/golden-fleece</a></div>
      <div class="footer-sub">本工具用于本机个人自动化；请遵守 X 的服务条款并自行承担使用风险。</div>
    </footer>
  </div>
</template>

<style>
:root {
  --bg: #0b0c0e;
  --panel: #15161a;
  --border: #26282f;
  --text: #eceae6;
  --muted: #9b968c;
  --faint: #928e85;
  --gold: #f2b62d;
  --gold-strong: #ffcb4f;
}
* { box-sizing: border-box; }
html { scroll-behavior: smooth; }
@media (prefers-reduced-motion: reduce) { html { scroll-behavior: auto; } }
body {
  margin: 0; background: var(--bg); color: var(--text);
  font: 16px/1.7 -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif;
  -webkit-font-smoothing: antialiased;
}
a { color: inherit; }
code { font-family: ui-monospace, "Cascadia Code", Consolas, monospace; font-size: 0.92em; background: #1c1e23; padding: 1px 6px; border-radius: 5px; }

.nav { position: sticky; top: 0; z-index: 50; background: rgba(11, 12, 14, 0.82); backdrop-filter: blur(14px); border-bottom: 1px solid #1b1d22; }
.nav-inner { max-width: 1080px; margin: 0 auto; padding: 12px 20px; display: flex; align-items: center; gap: 20px; }
.logo { display: flex; align-items: center; gap: 9px; text-decoration: none; }
.logo svg { width: 28px; height: 28px; }
.logo-name { font-weight: 800; font-size: 17px; letter-spacing: 0.5px; }
.logo-sub { font-size: 10px; color: var(--faint); letter-spacing: 1.8px; margin-top: 4px; }
.nav-links { margin-left: auto; display: flex; align-items: center; gap: 20px; font-size: 14px; }
.nav-links a { text-decoration: none; color: var(--muted); transition: color 0.15s; }
.nav-links a:hover { color: var(--text); }
.nav-gh { color: var(--gold-strong) !important; font-weight: 600; }

.hero { position: relative; overflow: hidden; min-height: 78vh; display: flex; align-items: center; }
.hero::before { content: ""; position: absolute; inset: 0; z-index: 1; pointer-events: none; background: linear-gradient(90deg, rgba(11, 12, 14, 0.95) 0%, rgba(11, 12, 14, 0.85) 46%, rgba(11, 12, 14, 0.12) 100%); }
.hero-canvas { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
.hero-inner { position: relative; z-index: 2; max-width: 1080px; margin: 0 auto; padding: 90px 20px 80px; width: 100%; }
.hero-badge { display: inline-block; padding: 4px 14px; border: 1px solid rgba(242, 182, 45, 0.4); border-radius: 999px; color: var(--gold-strong); font-size: 12.5px; letter-spacing: 0.5px; background: rgba(242, 182, 45, 0.08); margin-bottom: 22px; }
.hero h1 { font-size: clamp(40px, 6.5vw, 68px); line-height: 1.12; margin: 0 0 20px; letter-spacing: 1px; }
.hero h1 .gold { color: var(--gold-strong); }
.hero-sub { max-width: 640px; color: var(--muted); font-size: 17px; margin-bottom: 30px; }
.hero-cta { display: flex; gap: 12px; flex-wrap: wrap; margin-bottom: 34px; }
.btn-gold, .btn-ghost { display: inline-flex; align-items: center; padding: 12px 26px; border-radius: 12px; font-weight: 700; font-size: 15px; text-decoration: none; transition: all 0.15s; }
.btn-gold { background: var(--gold); color: #221a02; }
.btn-gold:hover { background: var(--gold-strong); transform: translateY(-1px); }
.btn-ghost { border: 1px solid var(--border); color: var(--text); background: rgba(21, 22, 26, 0.7); }
.btn-ghost:hover { border-color: var(--gold); color: var(--gold-strong); }
.hero-points { display: flex; gap: 20px; flex-wrap: wrap; color: var(--muted); font-size: 13.5px; }
.hero-points span::before { content: "✦ "; color: var(--gold); }

.section { max-width: 1080px; margin: 0 auto; padding: 64px 20px 8px; }
.section-title { font-size: clamp(26px, 3.4vw, 36px); margin: 0 0 10px; letter-spacing: 0.5px; }
.section-sub { color: var(--muted); max-width: 720px; margin: 0 0 28px; font-size: 15.5px; }

.grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 14px; }
.card { background: var(--panel); border: 1px solid var(--border); border-radius: 16px; padding: 20px 20px 16px; transition: border-color 0.15s, transform 0.15s; }
.card:hover { border-color: rgba(242, 182, 45, 0.5); transform: translateY(-2px); }
.card-icon { margin-bottom: 10px; color: var(--gold-strong); display: flex; }
.card-icon svg { width: 22px; height: 22px; }
.card h3 { margin: 0 0 8px; font-size: 16.5px; }
.card p { margin: 0; color: var(--muted); font-size: 14px; }

.steps { display: grid; grid-template-columns: repeat(4, 1fr); gap: 14px; }
.step { background: var(--panel); border: 1px solid var(--border); border-radius: 16px; padding: 18px; }
.step-n { font-family: ui-monospace, Consolas, monospace; color: var(--gold); font-weight: 700; font-size: 13px; letter-spacing: 1px; margin-bottom: 8px; }
.step h3 { margin: 0 0 6px; font-size: 16px; }
.step p { margin: 0; color: var(--muted); font-size: 13.5px; }

.shot-section .shot { width: 100%; border-radius: 16px; border: 1px solid var(--border); box-shadow: 0 24px 60px rgba(0, 0, 0, 0.5); }

.codeblock { background: #111216; border: 1px solid var(--border); border-radius: 14px; padding: 18px 20px; overflow-x: auto; font-size: 13.5px; line-height: 1.8; color: #d8d5cf; margin: 0 0 18px; }
.codeblock code { background: none; padding: 0; }

.faq { display: grid; gap: 10px; margin-bottom: 40px; }
.faq details { background: var(--panel); border: 1px solid var(--border); border-radius: 12px; padding: 14px 18px; }
.faq summary { cursor: pointer; font-weight: 600; font-size: 15px; list-style: none; }
.faq summary::after { content: "+"; float: right; color: var(--gold); font-weight: 700; }
.faq details[open] summary::after { content: "−"; }
.faq details p { margin: 10px 0 0; color: var(--muted); font-size: 14px; }

.footer { border-top: 1px solid #1b1d22; margin-top: 60px; padding: 28px 20px 40px; text-align: center; font-size: 13.5px; color: var(--muted); }
.footer a { color: var(--gold-strong); text-decoration: none; }
.footer-sub { margin-top: 6px; color: var(--faint); font-size: 12px; }

@media (max-width: 860px) {
  .grid { grid-template-columns: 1fr 1fr; }
  .steps { grid-template-columns: 1fr 1fr; }
  .nav-links a:not(.nav-gh) { display: none; }
}
@media (max-width: 560px) {
  .grid, .steps { grid-template-columns: 1fr; }
  .hero { min-height: 64vh; }
  .hero-inner { padding-top: 64px; }
}
</style>
