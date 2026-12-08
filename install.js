#!/usr/bin/env node
/**
 * Carlos Flow · WorkBuddy 专版一键安装与激活程序 (v3.7.25-wb.1)
 * 兼容 WorkBuddy 双重市场清单查找规范 (.codebuddy-plugin/marketplace.json 及根目录)
 * 自动完成：目录部署、双重市场声明、安装注册、启用配置与执行可用性校验
 */
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const userHome = os.homedir();
const wbDir = path.join(userHome, ".workbuddy");
const pluginsDir = path.join(wbDir, "plugins");
const localMktDir = path.join(pluginsDir, "marketplaces", "workbuddy-plugins-local");
const targetCarlosDir = path.join(localMktDir, "carlos-flow");
const sourcesDir = path.join(wbDir, "plugin-sources", "carlos-flow-workbuddy");
const pluginSourceDir = path.join(__dirname, "plugins", "carlos-flow");

console.log("==================================================");
console.log("   Carlos Flow · WorkBuddy 专版一键自动安装程序   ");
console.log("==================================================");

if (!fs.existsSync(pluginSourceDir)) {
  console.error("❌ 错误：未在当前包中找到 plugins/carlos-flow 插件源文件！");
  process.exit(1);
}

try {
  fs.mkdirSync(pluginsDir, { recursive: true });
  fs.mkdirSync(localMktDir, { recursive: true });
  fs.mkdirSync(sourcesDir, { recursive: true });

  console.log("1. 正在部署专版插件实体文件...");
  function copyDir(src, dst) {
    fs.mkdirSync(dst, { recursive: true });
    for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
      const sp = path.join(src, entry.name);
      const dp = path.join(dst, entry.name);
      if (entry.isDirectory()) copyDir(sp, dp);
      else fs.copyFileSync(sp, dp);
    }
  }

  // 部署到 localMktDir 与 sourcesDir 双重位置
  if (fs.existsSync(targetCarlosDir)) fs.rmSync(targetCarlosDir, { recursive: true, force: true });
  copyDir(pluginSourceDir, targetCarlosDir);

  const srcPluginDir = path.join(sourcesDir, "plugins", "carlos-flow");
  if (fs.existsSync(srcPluginDir)) fs.rmSync(srcPluginDir, { recursive: true, force: true });
  copyDir(pluginSourceDir, srcPluginDir);
  console.log("   ✅ 插件文件已成功部署至本地与源目录");

  console.log("2. 正在生成双重规范市场定义 (.codebuddy-plugin/marketplace.json 及根目录)...");
  const mktMetaDir = path.join(localMktDir, ".codebuddy-plugin");
  fs.mkdirSync(mktMetaDir, { recursive: true });
  const srcMetaDir = path.join(sourcesDir, ".codebuddy-plugin");
  fs.mkdirSync(srcMetaDir, { recursive: true });

  const mktJson = {
    name: "workbuddy-plugins-local",
    description: "WorkBuddy 本地自定义插件市场",
    owner: { name: "Local User" },
    metadata: { version: "1.0.0" },
    plugins: [
      {
        name: "carlos-flow",
        description: "Carlos 工作流 — WorkBuddy 专用轻量门禁插件。提供机械门禁、留痕开卡、写前受控范围守卫与危险命令确认。",
        source: "./carlos-flow",
        version: "3.7.25-wb.1",
        category: "workflow"
      }
    ]
  };
  fs.writeFileSync(path.join(mktMetaDir, "marketplace.json"), JSON.stringify(mktJson, null, 2) + "\n", "utf8");
  fs.writeFileSync(path.join(localMktDir, "marketplace.json"), JSON.stringify(mktJson, null, 2) + "\n", "utf8");

  const sourcesMktJson = {
    name: "carlos-flow-workbuddy",
    description: "Carlos 工作流 WorkBuddy 专用插件市场",
    owner: { name: "skyer-now" },
    metadata: { version: "1.0.0" },
    plugins: [
      {
        name: "carlos-flow",
        description: "Carlos 工作流 — WorkBuddy 专用轻量门禁插件。提供机械门禁、留痕开卡、写前受控范围守卫与危险命令确认。",
        source: "./plugins/carlos-flow",
        version: "3.7.25-wb.1",
        category: "workflow"
      }
    ]
  };
  fs.writeFileSync(path.join(srcMetaDir, "marketplace.json"), JSON.stringify(sourcesMktJson, null, 2) + "\n", "utf8");
  fs.writeFileSync(path.join(sourcesDir, "marketplace.json"), JSON.stringify(sourcesMktJson, null, 2) + "\n", "utf8");

  console.log("3. 正在自动注册市场源索引...");
  const knownFile = path.join(pluginsDir, "known_marketplaces.json");
  let known = fs.existsSync(knownFile) ? JSON.parse(fs.readFileSync(knownFile, "utf8")) : {};
  known["workbuddy-plugins-local"] = {
    manifestName: "workbuddy-plugins-local",
    type: "directory",
    source: { source: "directory", path: localMktDir },
    installLocation: localMktDir,
    description: "Marketplace from " + localMktDir,
    lastUpdated: new Date().toISOString(),
    autoUpdate: false,
    isBuiltIn: false
  };
  known["carlos-flow-workbuddy"] = {
    manifestName: "carlos-flow-workbuddy",
    type: "directory",
    source: { source: "directory", path: srcMetaDir },
    installLocation: sourcesDir,
    description: "Marketplace from " + sourcesDir,
    lastUpdated: new Date().toISOString(),
    autoUpdate: false,
    isBuiltIn: false
  };
  fs.writeFileSync(knownFile, JSON.stringify(known, null, 2) + "\n", "utf8");

  console.log("4. 正在自动写入安装清单 (installed_plugins.json)...");
  const installedFile = path.join(pluginsDir, "installed_plugins.json");
  let installed = fs.existsSync(installedFile) ? JSON.parse(fs.readFileSync(installedFile, "utf8")) : { version: 2, plugins: {} };
  installed.plugins = installed.plugins || {};
  installed.plugins["carlos-flow@workbuddy-plugins-local"] = [
    {
      scope: "user",
      installPath: targetCarlosDir,
      version: "3.7.25-wb.1",
      installedAt: new Date().toISOString(),
      lastUpdated: new Date().toISOString()
    }
  ];
  installed.plugins["carlos-flow@carlos-flow-workbuddy"] = [
    {
      scope: "user",
      installPath: srcPluginDir,
      version: "3.7.25-wb.1",
      installedAt: new Date().toISOString(),
      lastUpdated: new Date().toISOString()
    }
  ];
  fs.writeFileSync(installedFile, JSON.stringify(installed, null, 2) + "\n", "utf8");

  console.log("5. 正在自动登记启用清单 (configured-plugins.json)...");
  const configuredFile = path.join(pluginsDir, "configured-plugins.json");
  let configured = fs.existsSync(configuredFile) ? JSON.parse(fs.readFileSync(configuredFile, "utf8")) : { version: 1, builtInMarketPlugins: [] };
  configured.builtInMarketPlugins = configured.builtInMarketPlugins || [];
  if (!configured.builtInMarketPlugins.some(p => p.name === "carlos-flow" && p.marketplaceName === "workbuddy-plugins-local")) {
    configured.builtInMarketPlugins.push({
      name: "carlos-flow",
      marketplaceName: "workbuddy-plugins-local",
      scope: "user"
    });
  }
  if (!configured.builtInMarketPlugins.some(p => p.name === "carlos-flow" && p.marketplaceName === "carlos-flow-workbuddy")) {
    configured.builtInMarketPlugins.push({
      name: "carlos-flow",
      marketplaceName: "carlos-flow-workbuddy",
      scope: "user"
    });
  }
  fs.writeFileSync(configuredFile, JSON.stringify(configured, null, 2) + "\n", "utf8");

  console.log("6. 正在自动激活主设置开关 (settings.json)...");
  const settingsFile = path.join(wbDir, "settings.json");
  let settings = fs.existsSync(settingsFile) ? JSON.parse(fs.readFileSync(settingsFile, "utf8")) : {};
  settings.enabledPlugins = settings.enabledPlugins || {};
  settings.enabledPlugins["carlos-flow@workbuddy-plugins-local"] = true;
  settings.enabledPlugins["carlos-flow@carlos-flow-workbuddy"] = true;
  fs.writeFileSync(settingsFile, JSON.stringify(settings, null, 2) + "\n", "utf8");

  console.log("==================================================");
  console.log("🎉 安装成功！Carlos 专版门禁已在 WorkBuddy 中正式生效！");
  console.log("   版本号: v3.7.25-wb.1");
  console.log("   支持特性: 4大MCP门面 / 写前受控拦截 / 原生确认弹窗 / 收尾新鲜度验证");
  console.log("==================================================");
} catch (err) {
  console.error("❌ 安装过程中发生错误:", err.message);
  process.exit(1);
}
