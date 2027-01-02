# Changelog

## v0.2.0 — 2027-01-02（稳定性：点赞风控退避 + 浏览器自愈 + 启动器监督 + CI）

- **点赞遇风控长退避**：点赞流程遇到 HTTP 429 或验证墙（`/account/access`、Arkose iframe）时，整条点赞管线退避 2 小时（`like.rateLimitBackoffMs` 可调），当前候选留在队列不扣重试次数——不再硬点 3 次后白白放弃；退避到期后照常继续。
- **浏览器自愈**：page crash、CDP 断开、浏览器上下文关闭都会立即丢弃旧引用，下一轮自动重建（page crash 时托管模式换一张新页、复用同一 Chrome；上下文关闭 / CDP 断开才重启专用 Chrome 或重新探测）；页面连续运行满 6 小时（`pageMaxAgeMs`）在轮次开始时就地回收——托管模式换一张新页，接管模式只刷新用户标签页，不动用户 Chrome。
- **启动器监督循环**：`金羊毛.vbs` 拉起的监督进程常驻（`data/launch.pid`），服务异常退出按 5s 起步指数退避自动重启（上限 60s）；`停止金羊毛.vbs` / 退出接口让服务干净退出时监督进程一并退出，强制停止路径先停监督再停服务，不会被反拉。
- **持续集成**：新增 GitHub Actions `tests` workflow，push/PR 跑 `node --test` 全量 80 项。
- 测试 68 → 80（61 单测 + 19 性质台账）。

## v0.1.6 — 2027-01-02（终审收尾：判定精度微调 + 文档与仓库卫生）

- 判定闸门再收紧一档：无强词时，弱词 + 兴趣词路径的兴趣得分封顶 2 分（「免费 + 一堆技术热词」的镜像/清单帖不再过线）；强词表不变——「截止/限时/试用/免费版」降档会误杀「学生版免费…今晚截止」这类真羊毛，留待标注数据再做。
- 载入时按当前公式重算 热度 score（新旧卡可比，热度排序不再全是旧公式遗留的高分卡）。
- 公开仓库卫生：verify 的 history/ledger/mutation/red 台账退出跟踪（本地保留）；CHANGELOG 各版标题改为面向用户的描述。
- 文案对齐：热度说明 / README 改新公式与「最新/热度」排序、删掉旧「导出到 data/export」句；README 注明改端口需同步 launch.mjs / stop.ps1。
- 测试 67 → 68（49 单测 + 19 性质台账）。

## v0.1.5 — 2027-01-02（判定精度收紧 + 稳定性与易用性修复）

- **F1 [major]** 羊毛判定收紧：dealKeywords 拆强/弱两档——强词（白嫖/领取/赠送/试用/兑换码/优惠码/限时/截止/credits/coupon/trial/giveaway/free tier…）2 分、弱词（免费/free/额度/优惠/福利/学生/教育）1 分；入榜须「强词 ≥1 或 总分 ≥5」——单字「学生」「free」不再够分。看板新增「最新 / 热度」排序开关。
- **F2 [minor]** 启动器失败可见：bootstrap catch 弹 MessageBox（指向 logs\launch.log）、launch.mjs 依赖安装失败/服务 20 秒未就绪弹提示；README 补「双击没反应看 logs\launch.log」。bootstrap.ps1 存为 UTF-8 BOM（Windows PowerShell 5.1 读无 BOM 中文会乱码炸语法）。
- **F3 [minor]** 点赞空位回收：每次点赞成功后 `_refillQueue()` 把最早的 `skipped:queue-full` 渠道补回队列尾——被永久放弃的新渠道轮流获得机会。
- **F4 [minor]** 44px 补齐宽度：`.src a/.alt-links a/.brand/.account-chip` min-width 44 + 居中、searchbox input 44 高、sortbox 44；390 宽实测 0 个 <44 可点目标。
- **F5 [minor]** TRACKING_PARAMS +aff/free/sku/interval（aff 链接、?free=1、?sku=&interval= 不再拆卡；载入迁移自动合并）。
- **F6 [nit]** prefers-reduced-motion 选择器权重修复（`.status-pill.running .dot`）——reduce 下 pulse 真停。
- **F7 [nit]** ≤340px 顶栏再收紧（icon 38px、gap 6）：280 宽 168→116px 两行。
- **F8 [nit]** README：打开官网/复制链接/复制摘要都会自动标已读；「一帖一卡 + altLinks」更新。
- **F9 [nit]** 公开仓库移除内部工作台账：workflow_status.md / test_ledger.md / policy.md / reports/ 退出 git（保留本地 + gitignore）。
- **F10 [nit]** 同帖链接加 title 说明。
- 测试 64 → 67（48 单测 + 19 性质台账）；verify 4 行 holds；realcalls 22/22。

## v0.1.4 — 2027-01-02（界面细节与可访问性修复）

- **F1 [major]** 「同帖链接」标签带 path（`github.com/soxoj/maigret` 而非 5 个一模一样的 `github.com`），title=完整 URL。
- **F2** 已读卡不再整卡 opacity 0.58：换 `background: var(--bg-elev)` + 摘要/host 降 `--muted`（对比度 ≈6.4:1 达 AA）。
- **F3** 落地页 `--faint` 改 #928e85、hero-points 用 `--muted` 13.5px、hero 文字侧加不透明渐变遮罩挡 3D 粒子。
- **F4** 日志抽屉打开即滚到最新行。**F5** 已归档标题写明「共 N 条 · 显示最近 300 条」。
- **F6** 「展开全文」只在摘要真被截断时才出现（实测 scrollHeight，不再按 140 字猜）。
- **F7** 删掉无反馈的重复「导出到 data/export」按钮；导出接口返回 file 时 toast 路径。
- **F8** 头像 @error / 6 秒挂起兜底到首字母；账号 chip 加 aria-label；窄屏 ≥44px。
- **F9** 抽屉打开时 header/main 加 inert，Tab 焦点不再跑到遮罩后。
- **F10** toast `role=status aria-live`；tab 补 `role=tab`/`aria-selected`；页面补 h1（sr-only）。
- **F11** 窄屏补齐 <44px 触控目标：展开键/同帖链接/原帖/搜索框/品牌/账号键/按钮全部 44。
- **F12** 出错横幅改人话（约 15 秒后自动重试，原文进 title）；**成功一轮后清除 lastError 并推送**（旧错误横幅不再常驻）。
- **F13** README ×2 + 落地页「未读永远排最前」旧文案改为「留在原位变暗」。**F14** 账号抽屉删与 @handle 重复的 UID 行。
- **F15** `prefers-reduced-motion`：看板停 pulse/cardNew，落地页关平滑滚动。**F16** DESIGN.md 对齐 shipped CSS。
- **F17** ≤340px 隐藏品牌文字（顶栏回两行）。**F18** 落地页功能卡 emoji → 线性 SVG 图标；看板实拍重截（无焦点环）。
- **F19** 未登录空态三步引导改为「打开登录窗口」路径。**F20** 待赞队列→待点赞（title 说明）；热度加公式 title 与 aria-label。
- 真机复验：浏览器实点 F1/F2/F4/F5/F6/F9/F10/F11/F14/F20；64/64 测试；verify 4 行 holds；realcalls 22/22。

## v0.1.3 — 2027-01-01（夜间静默点赞 + 一帖一卡 + 界面修复）

- **B-01** 大库写盘节流自适应：渠道 >2000 时 `saveSoon` 去抖 2.5s→15s（`_saveDelay()`），压缩 6MB 级整库重写的写入放大；崩溃最多丢最近 15s 新卡（下一轮重扫）。
- **B-02** `_writeAtomic` 加 fsync（`writeFileSync(tmp, data, { flush: true })`）；`saveConfig` 改 tmp+rename 原子写。
- **B-12** 夜间静默点赞：`like.quietHours`（默认 [0,7]）内 `_likeGate` 返回 `quiet`，候选保持 pending 留到早上——对齐「不一天 24 小时一直点赞」。
- **B-07** 启动器依赖安装优先 `npm ci --omit=dev`（按 lock 严格复现），失败回退 `npm install`。
- **B-08** 新增 `GET /api/health` 轻量探活（pid/uptime/rss/engine/browser）；`launch.mjs alive()` 改打它，不再为探活下载 6MB `/api/state`。
- 测试 62 → 64（46 单测 + 18 性质台账）；realcalls 矩阵 20 → 22（+archive +health，待复跑）。
- **R3-F1 [blocker]** 「全部」页签排序去掉 read 维度：打开/复制/标已读后卡片留在原位只变暗 + ✓已看徽标，不再跳到列表尾部。
- **R3-F2 [major]** 筛选/搜索 0 结果时显示「没有匹配的渠道 + 清空筛选」，不再误显首次引导空态。
- **R3-F3 [minor]** 一条推文只建一张主卡：其余链接挂卡内「同帖链接」（`altLinks` ≤5）；旧数据迁移再收敛 900 张（归档保留）。
- **R3-F4 [minor]** `--faint` #6e6a62→#928e85（对比度 3.36→5.5+，达 AA）；来源行/展开全文/设置说明等次要文字更可读。
- **R3-F5 [minor]** 落地页 FAQ 更新（TTL 2 天归档 / 硬上限 20000 / 日志 7 天）+ 新看板实拍截图；`npm run build:site` 重建 docs/。
- **R3-F6 [minor]** 四个抽屉改 dialog 语义（role=dialog aria-modal）：打开焦点进入关闭键、Esc 关闭、关闭归还焦点给触发按钮。
- **R3-F7 [minor]** SSE 断连显示「连接已断开，正在重试」横幅（onopen 清除）。
- **R3-F8 [nit]** 390px 窄屏：顶栏收敛为 2 行（隐藏账号文字）、标签单行横滚、触控目标 44px。
- **R3-F9 [nit]** 「退出程序」「退出 X 登录」二次点击确认（3 秒窗口）。
- 真机复验：realcalls 22/22；浏览器实点 F1/F2/F3/F6/F8/F9；迁移 dropped 900；64 测试全绿。

## v0.1.2 — 2027-01-01（稳定性、去重与台账修复）

- **F1 [blocker]** 页面被关/崩后重建时，capture 监听随每轮 `_round()` 重挂（WeakSet 按 page 去重），不再出现「状态显示刷推荐流但不再入库」。
- **F2 [blocker]** 羊毛判定必须命中至少一个 deal 词；兴趣词不再对 deal 词双重计分（免费/free/额度）。真机抽检新入库渠道 score 7–15，单字噪声消失。
- **F3** 恢复 data/config.json 中文关键词（上一轮 PowerShell 验收脚本 UTF-8 事故导致被写成 ??）；realcalls.ps1 改为 UTF-8 字节体。
- **F4** URL 归一补 17 个展示/促销参数（lang/pli/usp/promo_campaign…）、github.com 路径小写去 .git；载入时自动迁移合并重复卡（实测 merged 19 / migrated 475）。
- **F5** 便携 Node 场景：bootstrap 把 node 目录加入 PATH，launch.mjs 优先用 process.execPath 旁的 npm。
- **F6** 点赞失败不再白占 60–150s 节流窗：_doLike 等待 like/unlike 12s + reload 重试一次；失败仅 15s 冷却。
- **F7** 真实抓包 fixture 二次脱敏（0 真实账号 / 0 真邮箱）。
- **F8** store 日志新增「新渠道」「去重合并」事件。**F10** 淘汰渠道经 SSE `removed` 事件同步到标签页。**F11** 每日点赞上限允许设 0。
- **F9 defer**：SSE 首帧仍为全量（本地 0.057s，单用户工具；记录为已知取舍）。
- **D-01 [P1]** 淘汰悬崖：渠道淘汰改为 TTL 为主（`retentionDays` 默认 2 天未再见到即归档进 `data/archive/` 并移除，已读未读一视同仁），`maxChannels` 5000→20000 仅作硬安全阀；TTL 窗口内 5001 张未读不再被静默删（回归测试）；淘汰写一条汇总日志。
- **D-02 [P1]** 达日上限后不再永久清空点赞队列：`daily-cap` 与 `wait` 同等对待，候选保持 pending 留到次日额度恢复；`already` 判定提前，上限期间已赞候选照常滚出。
- **D-04 [P2]** 点赞队列上限 200→500（`LIKE_QUEUE_MAX`）；**D-06 [P2]** 重启重建队列时超出上限/无来源的 pending 标 `skipped:queue-full`，不再永久悬挂。
- **D-08 [P3]** 默认 interests 去掉与 deal 词重复的 3 个死项（额度/free/免费）。
- **R2-F1 [blocker]** 引擎看门狗：`_roundGuarded` 本轮超 10 分钟（`roundTimeoutMs`）即判超时并 `bm.close()` 重置浏览器连接；`page.mouse.wheel/move`、`page.evaluate`、`page.$` 全部套 15–20s 超时；登录探测失败视为引擎故障抛出（不再误判 needLogin）；连续 3 次 round 失败同样重置。真机事故：08:50Z 起引擎卡死 feed 1.5 小时无自愈 — 修复后重启复验 round 恢复推进。
- **R2-F2 [major]** 一条推文最多入库 3 张卡：`pickTweetLinks`（`MAX_LINKS_PER_TWEET=3`，t.me/linktr.ee 等聚合 host 排最后）；旧数据载入迁移收敛 2082 张（归档保留）；真机 40 链推文实测截为 3 张。
- **R2-F3 [major]** attached-CDP 模式「退出 X 登录」只清 x.com/twitter.com 的 Cookie，不再清空用户日常 Chrome 全部站点 Cookie；managed 模式行为不变。
- **R2-F4 [minor]** 看板新增「已归档」抽屉（`GET /api/archive`，最新 300 条 + 总数），TTL/上限移除的渠道有 UI 入口可查。
- **R2-F5 [minor]** 推荐/邀请参数（start/code/pid/coupon/c/ref_code/userCode/invite/mwbv）计入追踪参数，载入迁移再合并 18 张重复卡。
- **R2-F6 [minor]** 点赞失败重试 ≤3 次（放回队尾、15s 冷却），3 次后才 `skipped:failed`。
- **R2-F7 [minor]** 性质台账补 3 条（TTL+链接截断 / daily-cap 不清队列 / 推荐参数与聚合排序）→ 18 项 sampled。
- 测试 43 → 62 项（44 单测 + 18 性质台账）。

## v0.1.1 — 2027-01-01

四类验收（UI 截图 / 真实调用 / 真实 E2E / 独立代码复审）后的修复版。

### 修复
- **数据安全**：`channels.json`/`state.json`/`seen.json` 改为 tmp+rename 原子写；损坏的 JSON 文件改名 `.corrupt-<ts>` 留证而不是被当空库覆盖；写失败限次重试。
- **采集**：managed Chrome 页面被关/崩后不再重复 launch 卡死（复用存活 context + 并发去重）；引用/转推内嵌原推不再被重复提取为独立推文；`showWindow` 最小化窗口两步恢复。
- **平台**：`/api/*` 未匹配 GET 返回 404 JSON（不再落 SPA 兜底）；`GET /api/control` → 405；畸形 JSON → 400；超大 body → 413；静态目录前缀穿越修复；`/api/logs` 单行容错；SSE 响应注册 error 监听。
- **去重**：URL 查询参数排序（参数顺序不再拆成两张卡）；`externalLinks` 只接受 http(s)（挡 `javascript:`/`data:`）。
- **看板**：`post()` 检查 `r.ok` 并弹出真实错误；`markRead` 失败回滚；关键词高亮单次扫描（不再二次替换拆坏 `<mark>`）；日志时间本地时区；移动端操作按钮不再压字换行（2 列网格 + nowrap）；280px 极窄屏域名词溢出修复；分页渲染 200 条/页 + 「显示更多」。
- **实时**：SSE 改为增量（`meta` ~1KB + `channels` 增量），去掉每 350ms 全量 6MB 推送。
- **点赞**：失败候选标记 `skipped:failed` 不再悬挂；失败不写空天账本。
- **首屏**：新增「待赞」徽标；`clampStr` 按码点截断不切半 emoji。
- **启动器**：`stop.ps1` 校验 PID 归属后才 kill；服务器没起来时不再乱开浏览器；`bootstrap.ps1` 兼容 CRLF 清单与损坏的 node 探测；自启卸载如实提示。
- **落地页**：three-hero `prefers-reduced-motion` 单帧、离屏暂停、pointer 旋转乘 dt；prerender 函数式替换；截图相对路径。
- **测试**：24 → 28 项（字面量渠道 id 稳定、参数顺序、twitter.com 旧域名、非 URL 跳转参数、引用/转推）；新增 `verify/` 性质台账 4 行 15 项 sampled 检查（must-not-break）。

## v0.1.0 — 2026-12-31

首个公开版本：推荐流 7×24 扫描（CDP 被动截获 HomeTimeline/SearchTimeline/TweetDetail）、关键词轮搜、羊毛判定、URL 规范化去重、节制自动点赞（60–150s 间隔、日上限 150）、Vue3 实时看板（一键复制、已读变色、账号管理、日志抽屉）、静默启动器（bootstrap 自动装依赖/便携 Node）、Three.js SSR 落地页 + GitHub Pages。
