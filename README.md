# Carlos Flow · WorkBuddy 专用轻量门禁插件 (v3.7.25-wb.1)

本仓库是 **Carlos 工作流 (Carlos Flow)** 面向 **WorkBuddy 桌面端**用户的专属发布仓库，与公网通用版（npm `carlos-flow`）相互独立、互不影响。

> ⚠️ 本仓库**只适配 WorkBuddy**。请勿把公网通用版直接装进 WorkBuddy——两者的宿主钩子协议、MCP 入口与路径约定不通用。

---

## 🌟 核心功能

1. **4 个核心门面工具**：`carlos_task`（留痕开卡）、`carlos_verify`（真实验证）、`carlos_review`（双轴复核）、`carlos_manage`（状态/撤销/还原）；
2. **写前受控保护**：在 Git 受控项目中，未开卡或越界写入在**写前**坚决阻断（deny），不是写后回滚；
3. **Shell 重定向范围校验**：`>`、`>>`、`tee`、`Out-File/Set-Content` 等写目标与写工具走同一套范围校验，越界即拦；
4. **敏感操作默认阻断**：破坏性 Shell 命令与敏感配置写入（`.workbuddy`/`.git`/`.env` 等）默认 `deny` 并附 `codebuddy.ai/approval` 元数据——宿主钩子只有 allow/deny 两条分支，返回 `ask` 会被当成放行，所以确认入口是 `$门禁` 开卡或显式免检通道；
5. **收尾新鲜度验证**：模型结束回合时检查改动是否已通过验证，防死循环阻断；
6. **彻底 Fail-Closed**：异常、坏输入、顶层报错一律拦截（deny + exit 2），不依赖开发机私有接口，无网络外泄。

---

## 🖥️ 环境要求

| 项 | 要求 |
|---|---|
| WorkBuddy 桌面端 | 5.12.3 及以上 |
| Node.js | 18+（WorkBuddy 内置运行时即可，无需单独安装） |
| Git | 需可用（门禁的代码状态指纹依赖 git） |

---

## 📥 安装方式一：原生插件市场（推荐 ✅）

这是 WorkBuddy 官方支持、也是本仓库结构已对齐的首选方式，无需手动改任何 JSON 配置。

1. 打开 WorkBuddy → **插件市场 / Plugin Marketplace** → **添加市场 / Add Marketplace**；
2. 填入本仓库地址：
   ```
   https://github.com/skyer-now/carlos-flow-workbuddy
   ```
3. 在市场里找到 **carlos-flow**，点击**安装**，随后**启用**；
4. **重要——生效时机**：安装后 `carlos_*` 工具**不会立即进入当前会话**。请**新开一个对话**，或执行 `/reload-plugins`，工具才会出现。

> 本仓库根目录与 `.codebuddy-plugin/` 下均已提供符合 WorkBuddy 规范的 `marketplace.json`（`source` 指向 `./plugins/carlos-flow`），因此通过 GitHub URL 添加市场不会再报 `Cloned repository has no complete marketplace.json snapshot`。

---

## 📦 安装方式二：离线/手动备选（高级）

仅在**无法联网**或市场安装受限时使用。此方式会写入本机插件注册信息，属于高级操作，遇到重复实例/注册异常时请优先改用方式一。

1. 点击本页右上角 **Code → Download ZIP** 下载源码并解压；
2. 进入解压目录，运行：
   ```bash
   node install.js
   ```
3. 重新打开 WorkBuddy，并**新开会话**使工具生效。

---

## 🛠️ 4 个工具怎么用

门禁是「机械约束」，约束写在插件代码里而非提示词里。典型一轮：

| 工具 | 作用 | 典型时机 |
|---|---|---|
| `carlos_task` | 提交任务卡留痕、开卡、认领、派发 | 改代码前先开卡，写清 `scope`（可改文件范围）、`acceptance`（验收标准）、`verify.cmd`（验证命令） |
| `carlos_verify` | 跑真实验证命令、负对照证伪、越界自查 | 改完代码后，用任务卡里的 `verify.cmd` 实跑 |
| `carlos_review` | 双轴（规范/规格）独立复核与裁定 | 验证通过后做独立审查 |
| `carlos_manage` | 查状态、一键撤销、回滚计划、免检开关 | 查看当前卡状态或回滚子 Agent 改动 |

新文件授权、敏感路径写入会要求用户在卡片上**明确确认**（不接受 `confirmed=true` 自批），这是设计使然。

---

## 🔍 故障排查

| 现象 | 原因 | 处理 |
|---|---|---|
| 添加 GitHub 市场报 `no complete marketplace.json snapshot` | 旧版本仓库市场清单位置不符规范 | 升到本仓库最新 `main`（已内置 `.codebuddy-plugin/marketplace.json` + 正确 `source`） |
| 市场加上了、插件也装了，但对话里**没有** `carlos_*` 工具 | 工具不会即时进入当前会话 | **新开会话**或 `/reload-plugins` |
| CLI / 自动化脚本安装失败 | 当前环境 `CODEBUDDY_DISABLE_PLUGIN_INSTALLS=1` 禁用了安装通道 | 临时设为 `0`，或改走桌面端 UI 安装 |
| 同一插件出现**两个实例**、技能/钩子重复 | 从「本地快照目录」和「GitHub 市场」各装了一次 | 只保留**一个**来源（推荐方式一 GitHub 市场），移除多余的本地快照源 |
| 开卡被连续拒绝 | 缺少必填字段 | 补齐 `scope` / `acceptance` / `verify.cmd`；新文件需 `newFilesReason` 与用户原话 `quote` 锚点 |
| 验证提示「工作区指纹读取失败 / not_a_git_repo」 | 项目目录不是 git 仓库 | 门禁的代码状态指纹依赖 git，请在 git 项目内使用 |

---

## 📄 版本

当前版本 **3.7.25-wb.1**，变更见 [CHANGELOG.md](./CHANGELOG.md)。

本专版与公网通用版独立维护，版本号带 `-wb.N` 通道后缀以作区分。

## 📜 许可

MIT License · Carlos Flow Contributors
