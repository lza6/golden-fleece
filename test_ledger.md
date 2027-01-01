# test_ledger.md — 金羊毛测试台账

更新时间：2027-01-01（v0.1.1 之后）

| 台账 ID | 类型 | 命令 / 入口 | 最近结果 | 证据 |
|---|---|---|---|---|
| U1 | 单元测试（46 项） | `node --test "test/*.test.mjs"`（全量 `node --test` 64 项） | 46 pass / 0 fail（全量 64/64） | 终端输出（v0.1.3：+夜间静默不清队列、+大库写盘节流边界） |
| U2 | 性质台账 sampled（18 项，4 行） | `node verify/run.mjs` | 18 pass / 0 fail；4 行 ledger `holds` | `verify/ledger.tsv`、`verify/red/*.txt`、`verify/mutation/*.txt` |
| U3 | mutate 注入（v0.1.2 复跑 3 行） | `100x verify mutate <id> --max 30` | like-gate 4/30、store-contract 6/30、dedupe-invariants 7/30（sampled，seed 1，行号漂移后样本不同） | `verify/mutation/*.txt` |
| C1 | 真实调用矩阵（22 项） | `scratch/realcalls.ps1`（→ `/api/state` `/api/archive` `/api/health` 等） | **22/22 pass**（v0.1.3，2027-01-01 22:2x） | `evidence/realcalls/realcalls.json` |
| C2 | SSE 帧契约 | 浏览器 EventSource 8s 统计 | init state 6.0MB ×1；meta ~983B；read→channels 1 条 | `evidence/ui-acceptance.json` sse 检查 |
| E1 | 真实 E2E（10 步） | 停止金羊毛.vbs → clone 空实例 → 金羊毛.vbs → 状态恢复 | 全过（登录态/已读/渠道保留；真机继续抓取） | `evidence/e2e.json` |
| I1 | UI 按钮级验收（25 项） | MCP Chrome evaluate 脚本 | 25/25 pass | `evidence/ui-acceptance.json` + `evidence/shots/*.png` |
| I2 | 100x shots 分辨率矩阵 | `100x shots http://127.0.0.1:43110 --label final --matrix all` | 15 视口 × 15 状态 = 55329 元素，broken 0，weak 6804 | `.100x/shots/final/matrix.md`、`matrix.json.seal`、`contact-sheet.png` |
| B1 | 压测 HTTP | `node scratch/bench.mjs` | logs 2586 QPS p95 11.6ms；state 7 QPS p50 261ms p95 758ms；read 3704 QPS p95 3.1ms；err 0 | `evidence/bench.json` |
| B2 | 压测 SSE | 同上 | 30 并发 9.8s，120 帧，全部连接存活 | `evidence/bench.json` |
| B3 | 压测纯逻辑 | 同上 | ingest 18 868 ops/s（3000 条 159ms，heap +5.3MB）；parser 0.39ms/屏（35 条） | `evidence/bench.json` |
| R1 | 独立复审（claude -p 分块） | 22 块 / 完成 14 块 | 3×FAIL → 2 个真 P1 已修 + 1 误报；63 findings 已 triage | `evidence/code-review/SUMMARY.md` |
| R2 | 100x 判官 round 2（subagent opus，HEAD d0c1a05） | `100x brief` → 判官 → `triage.md` → `100x triage` | 7 findings（1 blocker/2 major/4 minor）7 accept 全修（1401804）；round 3（UI/UX）运行中 | `.100x/review/round-2/`、`.100x/review/triage.md` |

## Seam Registry（接缝登记）

任何改动触达下列接缝 → 标记待复测 → 重跑对应测试后才能恢复 locked。

| 接缝 | 模块A | 模块B | 契约描述 | 最后验证 | 状态 | 关联证据 |
|---|---|---|---|---|---|---|
| capture→parser→store | capture.mjs / parser.mjs | store.mjs | extractTweets 产 {id,text,urls,favorited,...}；ingestTweet 需 dealHits>0 且 score≥3；每帖 ≤3 链 | 2027-01-01 | locked | `node --test`（parser/store/real-fixture 44 项） |
| engine→store（点赞） | loop.mjs | store.mjs | likeState 枚举 liked/pending/skipped:*；recordLike 幂等且失败不占额度；daily-cap/wait 不消费队列；失败重试 ≤3 | 2027-01-01 | locked | verify `like-gate-preconditions` + engine-like 测试 |
| engine↔browser（自愈） | loop.mjs | browser.mjs | bm.ensure() 返回 {context,page,mode}；bm.close() 置空并关/断（attached 只断 CDP）；看门狗超时/3 连败调用 | 2027-01-01 | locked | engine-like 看门狗测试 4 项 |
| store↔archive↔api | store.mjs `_archive` | main.mjs `/api/archive` | archive 行 = channel 对象 jsonl；端点返回 {total, items≤300}（url/host/path/summary/firstSeenAt） | 2027-01-01 | locked | 实测 total=2082 items=300 + 浏览器抽屉验收 |
| api↔web（SSE/命令） | main.mjs | web/dist（App.vue） | SSE 帧 state/meta/channels/removed/log；POST /api/read|config|control 返回 {ok}；错误 toast | 2027-01-01 | locked | realcalls 20/20（v0.1.1）+ 归档抽屉浏览器验收（v0.1.2）；realcalls 21 项待复跑 |
| web/src↔web/dist | web/src/App.vue+styles.css | web/dist/assets | vite build 产物入库，页面加载即新 UI | 2027-01-01 | locked | build:web 成功 + 浏览器实点 |

## 未自动化 / 人工项
- 真实 X 登录（需要用户手输账号密码/2FA）——已由用户完成一次，登录态持久化。
- X 侧行为随改版变化（GraphQL schema）——有真实抓包 fixture 回归护栏。
