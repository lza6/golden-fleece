# policy.md — 金羊毛 GoldenFleece 执行政策（写死的数值）

适用范围：本仓库（lza6/golden-fleece）。所有门禁数值如下，禁止写“适当/尽量”。

## 门禁

| 门禁 | 数值 / 规则 |
|---|---|
| 单元测试 | `node --test "test/*.test.mjs"` 必须 46/46 通过（全量 `node --test` 64/64），0 fail，0 skip |
| 性质台账（must-not-break） | `verify/ledger.tsv` ≥ 4 行且全部 `holds`；每行必须有 `verify/red/<id>.txt`（由 `100x verify mutate` 生成）；`node verify/run.mjs` exit 0（18 项 sampled） |
| 覆盖率 | 不启用行覆盖率阈值；以「性质台账 4 行 + 单测 46 项」作为纯逻辑覆盖口径。核心逻辑文件 `server/lib/{deals,store,parser}.mjs`、`server/engine/loop.mjs`（闸门）无台账行时不得发版 |
| 真实调用矩阵 | `evidence/realcalls/realcalls.json` 必须 22/22 pass，覆盖 200/400/403/404/405 + burst 20 |
| UI 验收 | `evidence/ui-acceptance.json` 全部 check pass；`100x shots --matrix all` 0 broken |
| E2E | `evidence/e2e.json` 全步骤 pass（含 VBS 停止/启动、干净 clone 空实例、登录态与已读保留） |
| 审查门禁 | 100x review judge 的 findings 必须逐条进 `.100x/review/triage.md`（accept/reject/defer + 理由）；存在未决 blocker 不得标记 Done |
| 证据门禁 | 任何“已完成/已修复/通过”必须附真实命令 + 退出码 + 输出摘要；无证据的申报一律作废 |
| 压测下限（本地） | `GET /api/logs` p95 ≤ 100ms；`POST /api/read` p95 ≤ 50ms；`GET /api/state`(5MB) p50 ≤ 1000ms；SSE 30 并发 6s 无断连；ingest ≥ 5000 ops/s |
| 健康检查 | `GET http://127.0.0.1:43110/api/state` → 200，`engine.running=true`（在已登录会话下） |

## 付费 API 红线

- 付费 API 真实调用：**禁止**（本仓库不使用任何付费 API；X 侧只有用户自有会话的只读截获 + 每分钟 ≤1 次、每日 ≤150 次、00:00–07:00 静默的点赞写操作）。
- 不得对生产/外部服务做压测；压测只打 127.0.0.1。

## 任务分级

- L1 低风险：文档/样式/文案改动 → 直接改 + 定向验证。
- L2 中风险：单模块逻辑（server/lib/*、web 组件）→ 改 + 单测 + `node verify/run.mjs`。
- L3 高风险：数据写入（store 落盘）、点赞写操作、发布/Git 历史 → 改 + 全部验收矩阵复跑 + 留回滚点（上一次 commit/tag）。

## 版本控制

- 本轮用户明确授权：允许 `git push origin main`、允许创建 tag 与 GitHub Release。
- **禁止 `--force` 推送**；禁止改写已推历史。
- 每次发版必须有 tag（语义化版本）+ release notes；发版前 `git status` 必须干净。
- 回滚点：上一个 tag（`v0.1.0` → `v0.1.1` 的坏回滚 = 重新发布上一 tag 的代码或 `git revert` 对应 commit）。

## 部署

- 部署面 = GitHub Pages（`docs/` 目录，`main` 分支 push 后自动构建）+ 本机服务（`金羊毛.vbs` 拉起 = 本地“热更新”）。
- 无常驻服务器/数据库，无迁移。
