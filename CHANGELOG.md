# 更新日志 (Changelog)

本专版面向 WorkBuddy 桌面端，版本号带 `-wb.N` 通道后缀，与公网通用版独立维护。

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
- **D2** 写前范围扩展到 Shell 重定向：`>`、`>>`、`2>`、`tee`、`Out-File/Set-Content/Add-Content/New-Item` 等写目标与写工具共用 scope + 新文件校验；敏感配置路径（`.workbuddy`/`.codebuddy`/`.claude`/`.git`/`.env`/`.npmrc`/`*.pem` 等）无条件 `ask`。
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
