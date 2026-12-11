## [3.7.26-wb.2] - 2026-12-11 — 引入备份完整性校验、卡片刷新窗口合并与会话存活三态分类

### 🛡️ 架构与安全 | Architecture & Security
- **备份完整性逐文件校验**：`src/dispatch.js` 新增 `validateBackupEntry` 与 `validateBackupSet` 导出函数，在任务派发与还原中逐目标核验文件物理存在性、安全路径边界、SHA-256 摘要一致性与敏感凭据内容排查，输出结构化校验报告。
- **收尾降级放行**：`adapters/workbuddy/stop.mjs` 适配 WorkBuddy 宿主跳过 MCP 服务的特性，支持 `falsify_unavailable` 降级事实识别，避免未跑负对照时造成回合收尾死循环阻断。

### ⚡ 性能与交互 | Performance & Interaction
- **卡片刷新窗口合并发送器**：`main.js` 新增 `CARD_UPDATE_WINDOW_MS = 4500` 与 `scheduleThrottledCardUpdate` 窗口合并发送器，在宿主卡片 4.5 秒重绘频控窗口内只保留最新一帧合并发送，彻底根除高频 `rate-limited` 错误；`isUrgent=true` 时保留立即穿透。

### 🧹 运维与维护 | Maintenance
- **会话存活三态判断与防误杀**：`adapters/workbuddy/maintenance.mjs` 新增 `classifyRun(dir, now)` 导出函数，细分识别 `live`（30 分钟内有用户消息、验证执行或目录变动的活跃会话，**绝对保护、永不归档**）、`terminal`（已终态且超期归档）、`orphan`（无状态文件且超期归档）与 `idle`（仅保留不移动）；单测 `N4` 覆盖 4 种状态断言全通。

### 🧪 测试 | Tests
- WorkBuddy 适配套件新增 `N4` 存活分类测试，修复本地时区与 UTC 切换导致审计日志按日期命名的匹配偏差，全量达 51/51 pass。

## [3.7.26-wb.1] - 2026-12-10 — 彻底移除选择任务卡交互，改为规则自动改判

### 🔒 核心改动 | Core Features
- **删除选择任务卡与倒计时交互**：物理移除 issueGrantCard、倒计时与允许本次弹窗，消除高频打扰，改为规则全自动安全改判。
- **无卡写文件强拦截**：修复 WorkBuddy 目录无 .git 导致的放行漏洞，无卡写文件默认阻断，需在聊天中说「开启免检」临时放行。
- **敏感凭据与破坏性命令硬阻断**：写真实密钥、宿主配置与 rm -rf / 破坏性 Shell 命令由门禁直接硬拦截（deny）。
- **新增轻量钩子审计与归档**：独立写入 wb-hook-*.jsonl（不破坏哈希链），自动 24h 节流归档超期终态与孤儿目录。
- **安装与运行健壮性保障**：优化 Bridge 快速握手与 stdio 直连降级，防止单测卡死；全量测试 487 项通过。

# 更新日志 (Changelog)

本专版面向 WorkBuddy 桌面端，版本号带 `-wb.N` 通道后缀，与公网通用版独立维护。

## [3.7.25-wb.3] - 2026-12-09

### 审计整改（预检只收紧不放宽）
- **钩子入口不可替换**：新增 `hook-commands-declared`，每个事件注册的钩子必须真的指向 `hook.mjs`；改成 `echo ok` 或删掉 command 直接判红，堵住 Stop / UserPromptSubmit 被静默改废。
- **结构校验**：新增 `hooks-structure`，事件与 `entry.hooks` 不是数组时判红，不再被 `continue` 跳过。
- **超时判据并集**：`type===command` 或带非空 `command` 都按命令钩子校验 timeout，删 type 与删 command 都绕不过；阈值导出为 `HOOK_TIMEOUT_MIN/MAX`，测试另用字面量独立守住上限。
- **状态读失败留诊断**：`hook.mjs` 在状态不可读时写 `CARLOS_WB_HOOK state_read_failed`（换行已消毒，防伪造日志行），stdout 协议不变，仍 fail-closed。
- 预检 20→22 项；适配层单测 43 项全绿；falsify 负对照对代码改动有效（改动前 exit 1 / 改动后 exit 0 / restore.ok）。

### 升级
- 已装 wb.2 的用户会在插件市场收到更新提示；升级后需重启 WorkBuddy 或 `/reload-plugins`。

## [3.7.25-wb.2] - 2026-12-09

本版为 WorkBuddy 桌面端**宿主真机验收**后的修订，重点修掉「确认语义被静默放行」与「钩子缺超时」两处，并把验收方法写进文档。

### 修复
- **敏感操作不再被静默放行**：WorkBuddy 宿主钩子只有 `allow` / `deny` 两条真分支（`"deny"===i?S=!1:"allow"===i&&(S=!0)`），此前返回 `permissionDecision:"ask"` 会让决策停留在 `allowed=true`，等于**放行**。现在收敛为：已开启免检通道 → `allow`（理由留痕），否则 → `deny` + `codebuddy.ai/approval` 原生确认元数据（`carlos-confirm / carlosGate / carlos_confirm`）。
- **钩子声明超时**：`UserPromptSubmit` / `PreToolUse` 各 20 秒、`Stop` 30 秒；预检新增 `hook-timeouts` 硬规则（缺失或越界判不可发布）。宿主默认 60 秒，卡死钩子会拖住整轮工具调用。
- **文档纠偏**：README 删掉「自动拉起原生 ask 确认框」的错误描述；新增 V1–V10 宿主验收清单与三个踩过的坑。

### 验收事实（Windows + WorkBuddy 5.12.3）
- 宿主日志：`Loaded plugin components for carlos-flow@workbuddy-plugins-local: 1 skill(s), 3 hook(s), 1 MCP server(s)`；`doConnect OK: server=plugin:carlos-flow:carlos-flow elapsed≈250ms`。
- 钩子经宿主 Git bash 链路实测：`UserPromptSubmit` 注入上下文（exit 0）；受控仓库无卡写入 `deny`（exit 2）；非受控临时文档 `allow`；敏感配置与坏载荷 `deny`（exit 2）。
- 同一事件此前匹配到 **2 条** carlos 钩子（`settings.json` 里残留手写钩子），清理后只剩 **1 条**。
- 适配层单测 42 项全绿；预检 20 项硬规则全绿。

### 升级提示
- 本修订与 wb.1 同版本号；已安装用户需重装或等待下一版本号发布后由市场提示更新。

## [3.7.25-wb.1] - 2026-12-09

### 核心安全硬化（B1–B6）
- **B1** judge 快照读取恢复路径包含校验：`readPreImageText` 以 `realpath` 限定备份落在 `judgeHome/snap/<sid>/` 内，杜绝越界读任意文件。
- **B2** 敏感键改为精确匹配：取代无边界子串匹配，避免 `verify_passed`/`passedCount` 等字段被整值误遮、同时修补 `bypassToken` 漏脱敏。
- **B3** 脱敏正则补全角分隔符 `[:=：＝]` 与 `is` 词边界 `\bis\b`：避免 `tokenism`/`authorization is required` 等自然语言被误判为凭据。
- **B4** 授权锚点不再被 200 字摘要截断：原话落盘拆分为 `summary`（≤200 展示）与 `anchor`（≤4000 脱敏全文），长消息的合法授权/quote 可正确锚定。
- **B5** `sha-*` 命名但缺 sha 的历史备份条目受控补全（从 blob 重算），commit/身份校验仍严格 fail-closed。
- **B6** 备份清理（prune）与崩溃恢复（recover）引用键对齐（win32 大小写折叠），避免被引用 blob 被误删。

### WorkBuddy 适配层硬化（D1–D5）
- **D1** fail-closed：坏 JSON、空 stdin、非对象、顶层异常一律 `deny` + `exit 2`，不再静默放行。
- **D2** 写前范围扩展到 Shell 重定向：`>`、`>>`、`2>`、`tee`、`Out-File/Set-Content/Add-Content/New-Item` 等写目标与写工具共用 scope + 新文件校验；敏感配置路径（`.workbuddy`/`.codebuddy`/`.claude`/`.git`/`.env`/`.npmrc`/`*.pem` 等）默认阻断（见上方验收修订）。
- **D3** `UserPromptSubmit` 注入宿主权威 `session_id` 与开卡引导；`PreToolUse` matcher 覆盖 `mcp__*__carlos_*` 工具前缀。
- **D4** `Stop` 收尾校验：需验证通过且验证时间不早于范围内文件最后修改时间；`stop_hook_active` 直接放行防死循环；免检改严格布尔，避免脱敏字符串误开免检。
- **D5** 打包与发布预检：`build-workbuddy` 统一三处版本；`presubmit-workbuddy` 19 项硬规则（裸入口、占位符、绝对路径、私有依赖、版本一致、事件/matcher 覆盖、非法文件、Cindy 私有 API 等）；新增适配层专项单测 39 条。

### 测试与工程
- 测试家目录隔离：凭据持久化套件零写入真实 `~/.carlos-flow`，隔离守卫 S1/S2/S3 具判别力。

### 市场与分发兼容（含 9adc8f3）
- 仓库根目录与 `.codebuddy-plugin/` 均提供符合 WorkBuddy 规范的 `marketplace.json`，`source` 指向 `./plugins/carlos-flow`，通过 GitHub URL 添加市场不再报 `no complete marketplace.json snapshot`。

### 文档
- 重写 README：原生插件市场安装为首选方式，`node install.js` 降为离线/手动备选；补齐环境要求、安装生效时机（新开会话 / `/reload-plugins`）、4 个工具用法与故障排查表。

### 已验证
- MCP stdio 握手通过，`tools/list` 暴露 4 个门面工具：`carlos_task`、`carlos_verify`、`carlos_review`、`carlos_manage`。
- 适配层专项单测 39/39、发布预检 19/19 通过。

### 待客户侧确认
- 真实 WorkBuddy 桌面端「添加 GitHub 市场 → 安装 → 新开会话 → 4 工具出现 → 越界写被拦」的端到端 GUI 流程，需在客户桌面实机确认（本仓库已满足其全部结构前置条件）。
