# Changelog

## v0.1.2 — 2027-01-01（round-1 判官 findings + 处刑审查 P1 修复）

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
- 测试 43 → 48 项（TTL 淘汰 / 硬上限 / 5001 未读不删 / daily-cap 不清队列 / 次日恢复点赞 / 已赞滚出 / 队列重建收尾）。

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
