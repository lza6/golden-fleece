# test_ledger.md — 金羊毛测试台账

更新时间：2027-01-01（v0.1.1 之后）

| 台账 ID | 类型 | 命令 / 入口 | 最近结果 | 证据 |
|---|---|---|---|---|
| U1 | 单元测试（44 项） | `node --test "test/*.test.mjs"`（全量 `node --test` 62 项） | 44 pass / 0 fail（全量 62/62） | 终端输出（v0.1.2，含 TTL 淘汰 / daily-cap 不清队列 / 队列重建 / 看门狗 / logout 作用域 / 链接截断 等新用例） |
| U2 | 性质台账 sampled（18 项，4 行） | `node verify/run.mjs` | 18 pass / 0 fail；4 行 ledger `holds` | `verify/ledger.tsv`、`verify/red/*.txt`、`verify/mutation/*.txt` |
| U3 | mutate 注入（v0.1.2 复跑 3 行） | `100x verify mutate <id> --max 30` | like-gate 4/30、store-contract 6/30、dedupe-invariants 7/30（sampled，seed 1，行号漂移后样本不同） | `verify/mutation/*.txt` |
| C1 | 真实调用矩阵（20 项） | `scratch/realcalls.ps1`（→ `/api/state` 等） | 20/20 pass | `evidence/realcalls/realcalls.json` |
| C2 | SSE 帧契约 | 浏览器 EventSource 8s 统计 | init state 6.0MB ×1；meta ~983B；read→channels 1 条 | `evidence/ui-acceptance.json` sse 检查 |
| E1 | 真实 E2E（10 步） | 停止金羊毛.vbs → clone 空实例 → 金羊毛.vbs → 状态恢复 | 全过（登录态/已读/渠道保留；真机继续抓取） | `evidence/e2e.json` |
| I1 | UI 按钮级验收（25 项） | MCP Chrome evaluate 脚本 | 25/25 pass | `evidence/ui-acceptance.json` + `evidence/shots/*.png` |
| I2 | 100x shots 分辨率矩阵 | `100x shots http://127.0.0.1:43110 --label final --matrix all` | 15 视口 × 15 状态 = 55329 元素，broken 0，weak 6804 | `.100x/shots/final/matrix.md`、`matrix.json.seal`、`contact-sheet.png` |
| B1 | 压测 HTTP | `node scratch/bench.mjs` | logs 2586 QPS p95 11.6ms；state 7 QPS p50 261ms p95 758ms；read 3704 QPS p95 3.1ms；err 0 | `evidence/bench.json` |
| B2 | 压测 SSE | 同上 | 30 并发 9.8s，120 帧，全部连接存活 | `evidence/bench.json` |
| B3 | 压测纯逻辑 | 同上 | ingest 18 868 ops/s（3000 条 159ms，heap +5.3MB）；parser 0.39ms/屏（35 条） | `evidence/bench.json` |
| R1 | 独立复审（claude -p 分块） | 22 块 / 完成 14 块 | 3×FAIL → 2 个真 P1 已修 + 1 误报；63 findings 已 triage | `evidence/code-review/SUMMARY.md` |
| R2 | 100x 判官（subagent opus） | `100x review-call` → Agent subagent | 见 `.100x/review/findings.md` 与 `.100x/review/triage.md` | 运行中/完成后归档 |

## 未自动化 / 人工项
- 真实 X 登录（需要用户手输账号密码/2FA）——已由用户完成一次，登录态持久化。
- X 侧行为随改版变化（GraphQL schema）——有真实抓包 fixture 回归护栏。
