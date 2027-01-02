# 金羊毛 GoldenFleece

**X 羊毛雷达**：本地桌面程序，后台 7×24 刷 X「为你推荐」+ 关键词轮搜，自动识别羊毛帖、提取官网链接、规范化去重，实时渲染成本地看板；并以节制的节奏给新渠道点赞，让推荐算法越刷越懂你。

> 开源 · MIT · 全程 127.0.0.1 本机运行 · 无遥测无上报

![金羊毛看板](docs/screenshot.png)

---

## 它解决什么问题

X 的「为你推荐」里藏着大量**免费 AI 额度、学生计划、云服务试用、限时优惠码**这类羊毛，但它们是流式的：刷过就没了、散落在不同推文里、同一个活动被无数人转发。

金羊毛把这条流变成一张**可逐个勾销的渠道清单**：

- 你只需要登录一次 X（在程序弹出的专用 Chrome 窗口里），之后它自己干活；
- 每条羊毛变成一个「渠道卡片」：域名、羊毛摘要（关键词高亮）、来源原帖、热度分；
- 一键复制链接 / 复制摘要 / 打开官网；看过的卡片留在原位变暗并标注「已看」，列表不跳位；
- 同一渠道（规范化 URL）永远只有一张卡，多条推文的来源自动合并；
- 自动点赞只给「新渠道 + 命中羊毛」的帖子，1–2 分钟一个、每日上限，用来把「为你推荐」喂成羊毛雷达。

## 功能特性

| 模块 | 说明 |
|---|---|
| 推荐流扫描 | 用你的登录态滚动 `x.com/home`，**被动截获**站点自己发出的 GraphQL 响应（HomeTimeline / SearchTimeline / TweetDetail），原文、链接、作者、时间一次拿全 |
| 关键词轮搜 | 看板里可编辑关键词清单（默认：羊毛 / 免费 API / 免费额度 / 白嫖 / DeepSeek 免费 / 免费 VPS / 学生 免费），引擎轮流搜「最新 / 热门」 |
| 羊毛判定 | 强羊毛词 ×2 + 弱词/兴趣词 ×1 打分：强词命中（或弱词+兴趣 ≥5）且有外链才收录；只展示原帖原文，不做任何编造 |
| 规范化去重 | `http→https`、去 `www.`、去尾斜杠、去 utm/追踪/推荐参数、解 Google/Facebook 跳转包装后取 `sha1` 前 12 位为主键；跨帖合并 sources；一条推文一张卡（其余链接挂卡内「同帖链接」；t.me 等聚合 host 排最后） |
| 自动点赞 | 只赞「新渠道 + 命中」的帖子；随机间隔 60–150s，每日上限 150（可调可关），夜间 00–07 点静默（候选留到次日）；点赞前核对状态，绝不重复赞；遇 429 / 验证墙等风控信号整体退避 2 小时（`like.rateLimitBackoffMs` 可调），候选留队不扣重试 |
| 实时看板 | Vue 3 深色金色主题：全部/未读/已读筛选、标签筛选、搜索（无结果有清空入口）、SSE 实时推送新卡（断线有横幅）、一键复制、已读变色（留在原位变暗） |
| 账号管理 | 自动识别当前 X 账号（头像 / 昵称 / @handle）；一键打开登录窗口、一键退出登录 |
| 日志黑匣子 | `logs/app-YYYYMMDD.log` 按天滚动保留 7 天 + 看板内实时日志抽屉；每次抓取、判定、去重、点赞、错误全可追溯 |
| 存储有界 | 渠道按 TTL 保留（`retentionDays` 默认 2 天未再见到即归档进 `data/archive/` 保留 14 天），硬上限 20000 兜底；看板「已归档」抽屉可回看被归档渠道；已扫推文 ID 环形 30000、点赞账本保留 8 天 |
| 启动器 | 双击 `金羊毛.vbs`：无窗口拉起；自动检测 Node ≥ 20（缺了下载便携版到 `runtime/node` 隔离环境）、自动装 npm 依赖、自动检测 Chrome；常驻监督进程——服务异常退出自动重启（5s 起步退避）；`停止金羊毛.vbs` 一键全停 |
| 快照导出 | 看板一键导出单文件 HTML 快照（数据内嵌，脱网可看） |

## 工作原理

```
┌────────────────────────── 本机（127.0.0.1）──────────────────────────┐
│  node server/main.mjs ─ 看板 http://127.0.0.1:43110（Vue3 SPA + SSE）  │
│      │                                                                  │
│      ├─ Engine（采集循环）                                              │
│      │    ├─ 轮次: 刷推荐的(22 屏) → 点赞检查 → 关键词轮搜 ×2 → 点赞检查 │
│      │    ├─ capture: page.on('response') 截获 /i/api/graphql/* 响应    │
│      │    ├─ parser: 递归找 tweet_results → 归一化 tweet 对象            │
│      │    ├─ deals: 打分 → externalLinks → canonicalizeUrl → 去重入库    │
│      │    └─ likes: 队列 + 闸门（间隔/日上限/已赞/新渠道）→ DOM 点 like  │
│      │                                                                  │
│      └─ BrowserManager ── Playwright 驱动系统 Chrome                   │
│            ├─ 优先接管已开调试端口的 Chrome（9222/9223/9333/9444）      │
│            └─ 否则用专用配置 chrome-profile/ 启动（窗口移到屏幕外运行） │
│                                                                         │
│  data/channels.json · data/state.json · data/seen.json · logs/          │
└─────────────────────────────────────────────────────────────────────────┘
```

- **不构造、不签名任何私有 API 请求**：所有数据来自页面自身发起的 GraphQL 响应，程序只做只读解析（唯一写操作是点赞，且走页面上的真实按钮）。
- **不存密码**：登录发生在你自己屏幕上的专用 Chrome 窗口，登录态只存在于本机 `chrome-profile/`（Cookie 由 Chrome 自己加密）。
- 为什么不能直接复制日常 Chrome 的登录态：Chrome 127+ 的 cookie 是 app-bound 加密（`v20`），换一个配置目录就解不开——这是 Chrome 的安全设计。所以首次需要在专用窗口登录一次，之后长期免登录。
- **自愈**：浏览器 page crash / CDP 断开 / 上下文关闭会立刻丢弃旧引用并在下一轮重建；页面跑满 6 小时（`pageMaxAgeMs`）自动回收；启动器常驻监督进程（`data/launch.pid`），服务崩溃按退避重启。

## 快速开始（Windows 10/11）

### 方式一：双击启动器（推荐）

```text
1. git clone https://github.com/lza6/golden-fleece.git
2. 双击「金羊毛.vbs」        —— 无窗口静默拉起（自动装依赖 / 缺 Node 自动下载便携版）
3. 浏览器自动打开看板 http://127.0.0.1:43110
4. 首次使用：点看板上的「打开登录窗口」，在专用 Chrome 窗口登录一次 X
5. 登录完成后自动开始：刷推荐流 → 轮搜关键词 → 渠道卡片实时冒出来
```

- 停止：双击「停止金羊毛.vbs」，或看板右上角「停止采集」（只停采集，数据与看板都在）。
- 崩溃自愈：服务异常退出会被监督进程自动拉起（5s 起步指数退避，最长 60s）；「停止金羊毛.vbs」会把监督进程一并停掉。
- 开机自启：双击 `安装开机自启.vbs`（写 HKCU Run）；`卸载开机自启.vbs` 移除。
- 手动：`npm install && npm start`，看板 `http://127.0.0.1:43110`。
- 双击后没反应或弹出失败提示：看 `logs\launch.log`（启动器）与 `logs\app-YYYYMMDD.log`（服务）的最后几行，常见原因是没有网络装不了依赖。

### 首次登录说明

引擎打开 `x.com/home` 会检测登录态；未登录时看板顶部会出现琥珀色横幅，点「打开登录窗口」会把专用 Chrome 窗口挪回屏幕并打开 X 登录页。账号密码 / Google / Apple 一键登录都可以——**密码直接输给 X 官方页面，金羊毛不接触**。登录成功后引擎自动继续，账号信息（头像、昵称、@handle）自动出现在顶栏与「账号管理」抽屉。

## 看板使用

- **顶栏**：运行状态（刷推荐流 / 搜索「关键词」/ 点赞中 / 等待登录 / 已停止）、今日点赞 x/150、已扫推文、渠道数、未读、待赞队列、当前账号 chip。
- **卡片**：
  - 左侧金色竖条 = 未读；标题区：host 徽标 + 域名 + 路径；右侧：`♥ 已赞` / `已看` / `热度 N`；
  - 摘要：原帖全文（关键词高亮，超长折叠「展开全文」）；标签 chips；`@作者 · 来源（推荐流/搜「kw」）· 首次发现时间 · 原帖 ↗`；
  - 操作：`打开官网` / `复制链接` / `复制摘要`（三者都会自动标已读）、`标已读/标未读`；
  - 多条推文指向同一渠道时显示「另有 N 条来源」。
- **筛选**：全部 / 未读 / 已读；标签 chips；搜索框（域名 / 摘要 / 标签）。
- **设置抽屉**（齿轮）：轮搜关键词（每行一个）、兴趣词、自动点赞开关 / 间隔 / 每日上限、下载 HTML 快照、退出程序。
- **账号管理**（点头像 chip）：账号资料、登录态、浏览器模式、Chrome 进程数、打开登录窗口、退出 X 登录。
- **日志抽屉**（终端图标）：实时尾随日志。
- **排序**：默认按首次发现时间倒序，可切「最新 / 热度」；已读卡留在原位变暗；新卡进入时金色闪烁提示。

## 配置

运行时配置保存在 `data/config.json`（看板里改即可；文件不存在时用内置默认值）：

```jsonc
{
  "keywords": ["羊毛", "免费 API", "免费额度", "白嫖", "DeepSeek 免费", "免费 VPS", "学生 免费"],
  "interests": ["api", "token", "deepseek", "claude", "openai", "gpt", "gemini", "大模型", "llm", "算力", "vps", "云", "free", "免费"],
  "like": { "enabled": true, "minIntervalSec": 60, "maxIntervalSec": 150, "maxPerDay": 150 }
}
```

更多行为参数（轮询屏数、阈值、渠道上限等）在 `server/lib/config.mjs` 的 `DEFAULT_CONFIG`（端口若改，需同步 `scripts/launch.mjs` 与 `scripts/stop.ps1` 里的 43110）。

## 目录结构

```
server/
  main.mjs              入口：HTTP API + SSE + 静态托管 + 生命周期
  engine/
    browser.mjs         Chrome 检测 / CDP 接管 / 专用配置启动 / 窗口挪回屏幕
    capture.mjs         GraphQL 响应监听（只读被动）
    loop.mjs            Engine：轮次调度（推荐流→点赞→关键词轮搜）、点赞队列与闸门、账号识别
  lib/
    parser.mjs          GraphQL → tweet 归一化（兼容 Tweet / TweetWithVisibilityResults / note_tweet）
    deals.mjs           打分、外链过滤、URL 规范化、渠道主键
    store.mjs           渠道库：去重合并、已读、点赞账本、淘汰归档、JSON 持久化
    logger.mjs          滚动日志 + 内存环 + 订阅（SSE）
    export.mjs          单文件 HTML 快照
    config.mjs / util.mjs
web/                    Vue 3 + Vite 看板（构建产物 web/dist，由 server 托管）
site/                   Vue 3 + Three.js 落地页（SSR 预渲染 → docs/，GitHub Pages）
scripts/                bootstrap.ps1 / launch.mjs（--supervise 监督进程）/ stop.ps1
.github/workflows/      CI：push/PR 跑 node --test
test/                   node:test 单测 + fixtures（含一份脱敏的真实 HomeTimeline 抓包）
docs/                   落地页构建产物（GitHub Pages 直接托管）
金羊毛.vbs · 停止金羊毛.vbs · 安装开机自启.vbs · 卸载开机自启.vbs
```

## 测试

```bash
npm test        # node --test：80 用例（61 单测 + 19 性质台账）；GitHub Actions CI 在 push/PR 上跑同一命令
```

覆盖：单测 61 项 + verify/ 性质台账 19 项（sampled）；覆盖：GraphQL 解析（三种 tweet 形态 + note_tweet + 墓碑 + 引用/转推不重复提取）、URL 规范化幂等与变体合并（含参数顺序、twitter.com 旧域名、非 URL 跳转参数、推荐/邀请参数、aff/free/sku/interval）、去重/来源合并/已读持久化/TTL 与硬上限淘汰、一帖一卡 + altLinks、羊毛判定强/弱词门槛（单字 免费/free/学生 不再够分）、点赞闸门（间隔/日上限不清队列/夜间静默不清队列/已赞/开关/队列重建/失败重试/空位回收）、点赞风控长退避（429/验证墙不烧候选，CDN 429 不误判）、浏览器 crash/断开监听与页龄回收、启动器监督循环（exit 0 停 / 指数退避 / 健康复位 / pid 归属）、引擎看门狗与浏览器重置、logout Cookie 作用域、字面量渠道 id 稳定、真实抓包 fixture（35 条推文）回归。

## 数据与隐私

- 所有数据在本机：`data/`（渠道库/状态/归档）、`logs/`（日志）、`chrome-profile/`（专用 Chrome 登录态）。
- 无任何网络上报；看板只绑定 `127.0.0.1`。
- 仓库不包含任何凭据；`data/`、`logs/`、`chrome-profile/`、`node_modules/` 均在 `.gitignore`。

## 已知限制

- 仅支持 Windows 10/11（核心引擎是跨平台 Node 代码，其他平台需要补启动器与 Chrome 路径探测）。
- 单账号、单实例。
- X 改版可能改变 GraphQL 结构：解析器按「递归找 `tweet_results`」写，对字段位置变化有容忍度，但极端改版下需更新 `server/lib/parser.mjs`（有 fixture 回归护栏）。
- 未登录时没有任何抓取能力（X 对未登录用户的推荐流不可见）。
- 「为你推荐」内容由 X 算法与你的账号历史决定；关键词轮搜是补充。
- 自动点赞属于对账号的写操作，请自行评估频率设置；可在设置里关闭。

## 开发

```bash
npm install
npm start                 # 后端 + 看板（已构建 dist）
npm run build:web         # 重建看板 → web/dist
npm run build:site        # 重建落地页 → docs/
npm test                  # 单测
```

## License

[MIT](LICENSE)
