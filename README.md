# Carlos Flow · WorkBuddy 专用轻量门禁插件 (v3.7.25-wb.1)

本仓库是 **Carlos 工作流 (Carlos Flow)** 面向 WorkBuddy 桌面端用户的专属发布仓库。

## 🌟 核心功能
1. **4 个核心门面工具**：`carlos_task`、`carlos_verify`、`carlos_review`、`carlos_manage`；
2. **写前受控保护**：在 Git 受控项目中，未开卡或越界写入坚决在写前阻断 (deny)；
3. **原生弹窗确认**：破坏性 Shell 命令与敏感配置写入自动拉起 WorkBuddy 原生 `ask` 确认框；
4. **收尾新鲜度验证**：在模型结束回合时检查改动是否已通过验证，防死循环阻断；
5. **彻底 Fail-Closed**：异常情况坚决拦截，不依赖开发机私有接口，零网络外泄。

---

## 📥 WorkBuddy 专版一键安装说明 (推荐)

客户无需手动修改任何 JSON 配置文件，只需一键运行安装器即可完成全自动部署与配置激活：

### 步骤 1：下载源码包
点击本页面右上角 **Code -> Download ZIP** 下载源码压缩包，并解压到任意文件夹。

### 步骤 2：执行一键安装
进入解压后的文件夹，打开终端运行：
```bash
node install.js
```
程序会自动将专版插件复制到本地市场目录，并全自动补齐 `installed_plugins.json`、`configured-plugins.json`、`settings.json` 等全部注册信息。

### 步骤 3：直接打开 WorkBuddy 使用
重新打开 WorkBuddy 桌面端，在对话中发送开发需求，Carlos 专版门禁便会自动在后台提供开卡、写前拦截与危险命令保护！
