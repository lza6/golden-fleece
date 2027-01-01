# Changelog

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
