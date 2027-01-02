# workflow_status.md — 金羊毛 GoldenFleece 主控编排台账

更新时间：2027-01-01（v0.1.1 + 四类验收 + 100x 收尾轮 + 处刑审查 P1 修复轮）
执行环境：Windows 10 / Node v24.22.3 / Chrome 159.0.8154.113 / 仓库 `Desktop/自动羊毛/golden-fleece`（lza6/golden-fleece）

## 0. 技能检查记录

| 检查项 | 结果 |
|---|---|
| 项目内 skills（`.claude/skills/`） | 有 vue/vite/threejs/seo/frontend-design 等；本轮未新增安装 |
| 100x skill 套件 | 已装（`~/.claude/skills/100x*`，CLI `~/.local/bin/100x`），本轮使用：verify/review-call/triage/shots/finish |
| four-track-acceptance skill | 已装并执行（`~/.claude/skills/four-track-acceptance`） |
| 项目规则文件 | `CLAUDE.md`（用户全局+项目）、`AGENTS.md`、`README.md`、`.100x/project.md` |
| 记忆 | ICM：`context-golden-fleece`、`errors-resolved`（v20 cookie 墙）、memoir `golden-fleece`（6 概念）；auto-memory 见 MEMORY.md |
| 新增依赖 | 无（复用 playwright-core / vue / vite / three 既有依赖） |

## 1. 需求追踪矩阵

| 需求（来源） | 实现位置 | 状态 | 证据 |
|---|---|---|---|
| 推荐流 7×24 抓取（被动截获 GraphQL） | `server/engine/capture.mjs`+`parser.mjs`+`loop.mjs` | ✅ 闭环 | 真机 35 条/屏；fixture `test/fixtures/real-home-timeline.json`；单测 28 |
| 羊毛判定 + 官网链接提取 | `server/lib/deals.mjs` | ✅ 闭环 | verify 行 dedupe-invariants；真机 4000+ 渠道 |
| URL 规范化去重（同 URL 一张卡、来源合并） | `server/lib/deals.mjs` + `store.mjs` | ✅ 闭环 | verify 行 store-contract；`test/deals.test.mjs` 10 项 |
| 关键词轮搜（可编辑、Top/Latest 轮换） | `loop.mjs` + 设置抽屉 `web/src/App.vue` | ✅ 闭环 | 真机轮换；ui-acceptance settings-save |
| 节制点赞（新渠道命中、60–150s、日上限 150） | `loop.mjs` `_likeGate/_likeStep` + `store.recordLike` | ✅ 闭环 | verify 行 like-gate-preconditions；真机 112 赞/日 |
| 实时看板（SSE 增量、筛选、搜索、一键复制、已读变色） | `web/src/App.vue` + `server/main.mjs` | ✅ 闭环 | ui-acceptance 25 项；sse-delta 检查；shots 0 broken |
| 账号识别 + 账号管理 | `loop.mjs _readAccount/logout` + 账号 drawer | ✅ 闭环 | 真机 听风 @DaRlgL7QcZ42165；ui-acceptance account-drawer |
| 启动器（VBS 静默、自动装依赖、便携 Node） | `金羊毛.vbs`/`bootstrap.ps1`/`launch.mjs`/`stop.ps1` | ✅ 闭环（便携 Node 分支静态确认） | e2e.json；launch.log |
| 日志黑匣子 + 有界存储 | `logger.mjs`/`store.mjs` | ✅ 闭环 | ui-acceptance logs；store 淘汰测试 |
| 开源发布（README/topics/release/Pages） | GitHub | ✅ 闭环 | v0.1.0/v0.1.1 release；Pages 200 |
| 落地页（Vue3+Three.js+SEO） | `site/` → `docs/` | ✅ 闭环（线上已验证 200） | pages check；shots |
| 真实 E2E / 真实调用 / UI 截图 / 独立复审 | evidence/* | ✅ 达标 | 见 §3 |
| 100x 正式收尾（verify 台账/polish/judge/finish） | `.100x/` + `verify/` | 🔄 本轮推进 | 见 §4 |

## 2. 任务拆解与状态（本轮）

| ID | 任务 | 角色 | 状态 | 证据 |
|---|---|---|---|---|
| T1 | 基线侦察（git/运行态/Pages/100x 缺口） | 主控 | Done | 会话记录：live 4083 渠道；Pages 200 |
| T2 | 100x 判官 round1（独立 subagent opus） | reviewer(subagent) | Doing→见 §4 | `.100x/review/findings.md` |
| T3 | verify 性质台账（4 行 15 项 + mutate 120 注入） | 主控 | Done | `verify/ledger.tsv`、`verify/red/`、`verify/mutation/` |
| T4 | must-not-break（properties） | 主控 | Done | `100x finish --check --stage must-not-break` → ready for the review |
| T5 | 100x shots 最终矩阵（修 280px broken） | 主控 | Done | `.100x/shots/final/matrix.md`：15×15=55329 元素，0 broken |
| T6 | 压测（HTTP/SSE/ingest/parser） | 主控 | Done | `evidence/bench.json` |
| T7 | 文档同步（CHANGELOG/policy/test_ledger/本文件/README 28 项） | 主控 | Done | 各文件 |
| T8 | asks 5 条证据补可查指针 | 主控 | Done | `.100x/project.md`；`100x prompt check` ok |
| T9 | 判官 findings triage + 修复 + 复验 | 主控 | 待 T2 | `.100x/review/triage.md` |
| T10 | 100x finish（REPORT + registry） | 主控 | 待 T9 | `.100x/REPORT.md` |
| T11 | 提交推送 + tag + release（v0.1.2 如需） | 主控 | 待 T9 | git |

并行机会：T2（判官）与 T3-T8 相互独立，已并行；T9 依赖 T2，串行。

## 3. 真实验证结果（本轮前已完成，证据在 evidence/）

- 单测 `node --test "test/*.test.mjs"`：**44/44**（全量 `node --test` 62/62；Node 24.22.3）
- verify 性质：`node verify/run.mjs` **18/18**，ledger 4 行 holds
- 真实调用：**20/20**（含 bad-json→400、GET /api/control→405、evil-origin→403、burst 20）
- UI 按钮级：**25/25**；100x shots：**0 broken / 55329 元素**
- E2E：**10/10**（VBS 停/启、clone 空实例、状态恢复）
- 压测（本机 127.0.0.1）：
  - `GET /api/logs?limit=50`：2586 QPS，p50 2ms，p95 11.6ms，p99 17.9ms，0 err
  - `GET /api/logs` conc16：2740 QPS，p95 10.2ms
  - `GET /api/state`（5MB+ 全量）：7 QPS，p50 261ms，p95/99 758ms（2 并发，0 err）
  - `POST /api/read` 切换：3704 QPS，p95 3.1ms
  - SSE 30 并发 × 9.8s：120 帧，全部存活
  - ingest：3000 条 159ms = **18868 ops/s**，heap +5.3MB；parser：**0.39ms/屏**（35 条）

## 4. 独立审查记录

- R1（上一轮）：claude -p 分块复审 22 块完成 14 块 → 2 个真 P1（原子写盘、engine 页关闭复活）+ 若干 P2/P3 已修（commit 54ee6f6）。8 块因本地网关超时未完成（诚实 partial）。
- R2（本轮）round 1：100x 判官 subagent（opus/effort max）→ 11 findings（2 blocker / 3 major / 4 minor / 2 nit），Ready to ship: **no**。triage：10 accept 全修（commit aaea309：F1 capture 重挂、F2 判定必须命中 deal 词、F4 归一+迁移合并 19 张、F5 便携 node npm、F6 点赞重试、F7 fixture 脱敏、F8 日志、F10 removed 事件、F11 上限 0；F3 数据事故修复），1 defer（F9 全量首帧）。round 1 已 closed。
- R2 round 2 判官复验进行中（同 lens）。

## 5. 阻塞/风险

- 无阻塞。
- 风险：登录态依赖用户自有 X 会话；X 改版会改 GraphQL schema（fixture 回归护栏 + 解析器容错）；单机单账号。

## 6. 处刑式审查（Executioner v2.0）与 P1 修复

裁定：⚠️ 修了再上（3 个 P1）。修复进度：

| 缺陷 | 级别 | 修复 | 验证 | 状态 |
|---|---|---|---|---|
| D-01 淘汰悬崖（5000 上限删未读；真实 4317 张 read=5） | P1 | TTL 淘汰（`retentionDays=2`，lastSeenAt 超窗归档移除）+ `maxChannels` 20000 硬安全阀 + 淘汰汇总日志 | 新测：TTL 移除 / 5001 未读不删 / 硬上限按最旧淘汰；`node --test` 48/48；verify 4 行 holds | ✅ Verified |
| D-02 日上限清空队列（复现 pending→skipped:daily-cap queue=0） | P1 | `daily-cap` 与 `wait` 同等不消费队列；`already` 提前 | 新测：cap 满队列保持 pending / 额度恢复后点赞 / 已赞仍滚出 | ✅ Verified |
| D-03 发布漂移（3 未推 commit / 0.1.1 vs CHANGELOG 0.1.2 / 台账 28 vs 实跑） | P1 | package 0.1.2；test_ledger/README/policy 数字同步（33/48）；commit→push→tag→release v0.1.2 | 待 round-2 判官回执后发版 | 🔄 进行中 |
| D-04 queue-full 67% | P2 | 队列上限 200→500（`LIKE_QUEUE_MAX` 统一 `_ingest`/`_rebuildQueue`） | 单测：_rebuildQueue 502→500+2 | ✅ Verified |
| D-06 pending 悬挂 22 | P2 | 超出上限/无来源的 pending 标 `skipped:queue-full` 收尾 | 同上 | ✅ Verified |
| D-08 interests 死项（额度/free/免费） | P3 | DEFAULT_CONFIG + data/config.json 各删 3 项 | 无行为变化（这些词只按 deal 词计分） | ✅ 已修 |
| D-05 批量已读/热度排序 | P2 | 排期下迭代 | — | ⏳ 已排期 |
| D-07 axe 可访问性扫描 | P2 | 排期下迭代 | — | ⏳ 已排期 |
| D-09 likeState 魔法字串 | P3 | 待办池（纯风格重构，无行为变化） | — | ⏳ 待办池 |

## 7. 判官 round 2（独立 subagent opus；HEAD d0c1a05）与修复

判官结论：Ready to ship: **no**；blocker 1 / major 2 / minor 4；triage 见 `.100x/review/triage.md`（7 accept 全修）。

| 发现 | 级别 | 修复 | 验证 |
|---|---|---|---|
| F1 引擎卡死 feed 1.5h 无自愈（真机事故：08:50Z 起 rounds 停在 206） | blocker | `_roundGuarded` 看门狗（`roundTimeoutMs` 默认 10min）+ `withTimeout` 套 wheel/move/evaluate/$ + 登录探测失败抛错 + 连续 3 次失败重置浏览器（`bm.close()`，attached 只断开不杀 Chrome） | 新测 7 项；真机重启（10:45Z）后 rounds 206→207 推进、采集恢复 |
| F2 一帖拆 50 张卡（75% 卡来自多链帖） | major | `pickTweetLinks` 每帖 ≤3 链（聚合 host 排后）；旧数据迁移收敛 `dropped 2082` 归档保留 | 新测 4 项；真机 40 链推文截为 3 |
| F3 attached 模式 logout 清全站 Cookie | major | attached 仅逐条清 x.com/twitter.com Cookie；managed 清整个专用配置 | 单测 |
| F4 归档无 UI 入口 | minor | `GET /api/archive` + 看板「已归档」抽屉（web dist 重建） | HTTP `total=2082 items=300` + 浏览器验收 |
| F5 推荐码参数拆卡 | minor | TRACKING_PARAMS +9（start/code/pid/coupon/c/ref_code/userCode/invite/mwbv）；迁移再合并 18 | 单测 + 迁移日志 |
| F6 点赞失败永久 skip | minor | 失败放回队尾重试 ≤3 次（15s 冷却），3 次后才 skipped:failed | 单测 |
| F7 mutation 击杀率弱 | minor | `properties.test.mjs` 15→18 项（TTL+截断 / daily-cap 不清队列 / 推荐参数+聚合排序）+ mutate 复跑 | `verify/mutation/*.txt` |

## 8. 主控编排轮（挂机收菜，2027-01-01 晚）

| 子任务 | 角色 | 输入 / 输出 | 验收 | 状态 |
|---|---|---|---|---|
| 技能与记忆体系 | memory-keeper | `.agent/rules.md` + 8 skills + 7 memory | 覆盖 add-new-api/add-new-feature/release-checklist/incident-rollback/verification-matrix/code-review-checklist/project-audit-sop/high-concurrency-checklist；audit-history/verified-scope/known-issues/optimization-log/change-index/decisions/tested-scope | ✅ Done（gitignored 本地） |
| HTML 变更报告 + 测验 | worker | `reports/change-report-2027-01-01.html`（8 节 + 10 题答案） | 自测 10/10（≥80%）记录在 `evidence/change-report-quiz.json`；impeccable 对比度修复 | ✅ Done |
| 方案对比（3 方案） | 主控 | 报告 §2：A 只修 P1 / B 全量修复+复验（采纳）/ C 重写引擎（否） | 权衡矩阵落盘 | ✅ Done |
| realcalls v0.1.2 复跑 | verifier | `scratch/realcalls.ps1`（+archive → 21 项） | 全 pass；`evidence/realcalls/realcalls.json` | ⏳ 待 round 3 判官结束后（会 stop/start 引擎） |
| 判官 round 3（UI/UX） | reviewer(subagent opus/max) | brief → findings → triage → 修复 | green light 或轮次上限 | 🔄 运行中 |
| Agent 管理 Agent | explorer(subagent) | 外部高价值实践 backlog（≤12 条，带来源/适用性/收益/风险/effort） | 主控评估入 backlog；停止条件=无新增高价值项 | 🔄 运行中 |
| 计划文档审计（§10） | doc-auditor（主控兼） | 扫描 repo md 5 份 + 本地 md/目录 | 结论：无「改进指南/计划/清单」类待办文档；5 份均为门面/长期台账/规范 → 保留例外；可删清单为空，无需归档目录 | ✅ Done |

## 9. Agent 管理 Agent · 外部实践 backlog 评估（explorer subagent，2027-01-01 晚）

12 条外部建议（每条带来源/适用性/收益/风险/effort）评估结论：

| ID | 建议 | 评估 | 处理 |
|---|---|---|---|
| B-01 | 大库写盘节流自适应（>2000 卡 15s） | 高价值低风险（6MB 级整库重写写入放大） | ✅ 本轮实现 |
| B-02 | `_writeAtomic` fsync + saveConfig 原子写 | 高价值低风险（掉电完整性） | ✅ 本轮实现 |
| B-12 | 夜间静默点赞 00–07 | 对齐用户原话「也不能一天24小时一直在点赞」 | ✅ 本轮实现（`quietHours:[0,7]`，quiet 不消费队列） |
| B-07 | `npm ci --omit=dev` 优先、回退 install | 低风险 | ✅ 本轮实现 |
| B-08 | `GET /api/health` 轻量探活 | 低风险（launch 不再下载 6MB state 探活） | ✅ 本轮实现 |
| B-09 | 抽屉对话框语义 + 焦点陷阱 + Esc | 中价值 UI | ⏳ 待 round-3 判官关卷（同在审 UI 避免冲突） |
| B-10 | a11y 静态清尾 + reduced motion | 中价值 UI | ⏳ 同上 |
| B-11 | `.card` content-visibility auto | 低风险 UI | ⏳ 同上 |
| B-03 | 点赞遇风控信号长退避（429/验证页检测） | 需页面内容启发式，误报风险中 | ⏳ backlog |
| B-04 | page crash / browser disconnected 监听 + 页龄回收 | 中价值；看门狗已兜底 3 连败重置 | ⏳ backlog |
| B-05 | launch.mjs 监督循环（崩溃自动重启） | 架构变化，新增常驻进程 | ⏳ backlog（待议） |
| B-06 | `.cmd` 启动器（VBScript 弃用预案） | 低风险；Win10 无迫切性 | ⏳ backlog |

停止条件：本轮采纳 5 条（B-01/02/12/07/08）已实施；其余入 backlog（B-09/10/11 判官后评估，B-03/04/05/06 排期），无新增高价值项即停。

## 10. 判官 round 3（UI/UX lens，opus/max，HEAD 1991e2f）与修复

判官结论：Ready to ship: **no**；blocker 1 / major 1 / minor 5 / nit 2；17 条历史修复全部复验 fixed。triage：**9 accept 全修**。

| 发现 | 级别 | 修复 | 验证 |
|---|---|---|---|
| F1 已读卡在「全部」里跳走（看过的渠道换不了颜色） | blocker | `channels` 排序去掉 read 维度：已在原位只变暗 + ✓已看徽标 | 浏览器实点：index 0→0、read class、read-badge；已恢复未读 |
| F2 搜索/筛选 0 结果误显首次引导 | major | `state.channels.length===0` 才首次引导；否则「没有匹配的渠道 + 清空筛选」 | 浏览器实点：zzzznotfound → 空态 + 清空恢复 200 卡 |
| F3 同帖 2–3 张卡重复 | minor | 一帖一卡：`MAX_LINKS_PER_TWEET=1` + `altLinks`(≤5) + `mergeAltLinks`；迁移再收敛 dropped 900 归档 | 5 处测试改断言；卡内「同帖链接 groq.com」实见；557 卡带 altLinks |
| F4 次要文字对比度 3.36:1 | minor | `--faint` #6e6a62 → #928e85（≈5.5:1 达 AA） | 亮度计算 + 视觉 |
| F5 落地页 FAQ 过时 + 旧截图 | minor | FAQ 改 TTL 2 天/上限 20000/夜间静默；重截 1554 宽新看板 → site/public/screenshot.png；build:site | docs/index.html 重渲染 7511B |
| F6 抽屉非对话框 | minor | 四抽屉 `role=dialog aria-modal`；打开焦点进关闭键、Esc 关、关闭还焦点给触发键 | 浏览器实点：focusInDrawer=true、Esc 关、focusBack=true |
| F7 断线无提示 | minor | `connected` ref + onerror/onopen；断线横幅「连接已断开，正在重试」 | 代码确认（未断线实测） |
| F8 窄屏 3 行/触控小 | nit | 顶栏隐藏账号文字（2 行）、chips 单行横滚、44px 触控 | 390×844 实测：topbar 143→117、首卡 524→361、44px、overflow 0 |
| F9 危险按钮无确认 | nit | 退出程序/退出 X 登录 二次点击确认（3s） | 浏览器实点文案「再点一次确认退出」 |

## 11. 判官 round 4（UI/UX 复验，HEAD bea39bf）与修复

判官结论：Ready to ship: **no**；blocker 0 / major 1 / minor 13 / nit 6（20 findings）；round-3 的 9 项修复全部复验通过。triage：**20 accept 全修**（v0.1.4）。

| 发现 | 级别 | 修复 | 验证 |
|---|---|---|---|
| F1 同帖链接只有域名（5×github.com） | major | altLabel=host+短 path（title=全 URL） | 实点：github.com/soxoj/maigret 等可分 |
| F2 已读卡 2.7–2.9:1 | minor | 去 opacity，换底 + 摘要/host --muted | 实测 opacity=1、rgb(155,150,140)、src #928e85 |
| F3 落地页 --faint/粒子压字 | minor | #928e85、hero-points --muted 13.5px、hero 渐变遮罩 | build:site 后页面含新值 |
| F4 日志抽屉不尾随 | minor | watch(showLogs) 打开即滚底 | 实点 scrollTop 6035=max 6034 |
| F5 归档 300/2982 未说明 | minor | 标题「共 N 条 · 显示最近 300 条」 | 实点文案 |
| F6 展开按钮误现 | minor | refreshClamped 实测 scrollHeight 决定 | 190 按钮 == 190 被截断 |
| F7 导出按钮无反馈/重复 | minor | 删重复按钮；export 返回 file 时 toast | 实点按钮已无 |
| F8 头像挂起空白圆 | minor | @error + 6s 挂起兜底首字母；chip aria-label；44px | 代码+实点（本机头像可载，挂起兜底走定时器） |
| F9 抽屉 Tab 逸出 | minor | drawerOpen → header/main inert | 实点 inert=true/false、焦点在抽屉 |
| F10 toast/tab/h1 语义 | minor | role=status aria-live；role=tab aria-selected；sr-only h1 | 实点属性 |
| F11 手机小触控目标 | minor | 展开键/链接/搜索框/品牌/账号/按钮 44px | 390×844 全部 ≥44，overflow 0 |
| F12 英文报错横幅 | minor | 人话横幅+title 原文；**成功一轮清 lastError**（真 bug 顺带修） | 测 lastError 清除；重启后横幅消失 |
| F13 未读最前旧文案 | minor | README ×2 + site 文案更新 | build:site |
| F14 UID 假字段 | minor | 删 UID 行 + README 同步 | 实点 uidRow=false |
| F15 reduced-motion | minor | 看板停动画；site 关平滑滚动 | CSS |
| F16 DESIGN.md 漂移 | minor | faint/token/窄屏 grid/三 icon-btn/已读规则对齐 | 本地文档 |
| F17 280px 三行顶栏 | nit | ≤340px 隐品牌文字 | CSS |
| F18 emoji 图标+焦点环截图 | nit | 线性 SVG 图标；blur 后重截截图 | docs 重建 |
| F19 needLogin 引导文案 | nit | needLogin 分支改「打开登录窗口」 | 代码 |
| F20 术语无解释 | nit | 待点赞 + title；热度 aria-label+公式 title | 实点 |

真实运维事件：02:59–03:04 引擎连续 `login probe failed: timeout: evaluate` ×3 + `timeout: wheel` → 看门狗 `重置浏览器连接` ×2 → round done 恢复（78 轮/日）——F1 看门狗链路活体验证。
