#!/usr/bin/env node
// adapters/workbuddy/hook.mjs — WorkBuddy 宿主事件统一接入入口 (stdio CLI)
//
// 职责（v3.7.25-wb.1 加固）：
// 1. 读取 stdin JSON，提取规范上下文（UserPromptSubmit / PreToolUse / Stop …）
// 2. 路由到 preflight、会话注入、stop 检查
// 3. 构造符合 WorkBuddy Hook 协议的 stdout JSON 与退出码
//
// fail-closed 边界（本文件是门禁的最后一道）：
//   · stdin 不是合法 JSON          → deny + exit 2（以前是静默 exit 0 = 放行）
//   · 顶层异常（任何未捕获错误）   → deny + exit 2（以前是 exit 0 = 放行）
//   · 载荷不是对象 / 无法理解的事件 → deny + exit 2
//   · 只有明确的未知**事件名**（如 SessionStart）才放行，因为那不是工具调用，拦了会打断宿主

import { extractHostContext } from './host.mjs'
import { injectTrustedSession, buildUserPromptContext } from './session.mjs'
import { evaluatePreflight } from './preflight.mjs'
import { evaluateStop } from './stop.mjs'

const DENY_TEXT = '[Carlos 阻断] 钩子输入无法解析或内部异常，fail-closed 拒绝本次操作。'

/** PreToolUse 形状的 deny 响应（也是“无法判定事件”时的默认形状）。 */
function denyResult(reason, exitCode = 2) {
  return {
    exitCode,
    stdout: JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: reason || DENY_TEXT,
      },
    }),
  }
}

function stopBlockResult(message) {
  return {
    exitCode: 2,
    stdout: JSON.stringify({ allowed: false, blocking: true, message }),
  }
}

export async function handlePayload(raw) {
  let ctx
  try {
    ctx = extractHostContext(raw)
  } catch (e) {
    return denyResult(`[Carlos 阻断] 载荷解析异常 (${e?.message || e})，fail-closed 拦截。`)
  }

  if (!ctx || ctx.ok !== true) {
    return denyResult('[Carlos 阻断] 钩子载荷不是可识别的 JSON 对象，fail-closed 拦截。')
  }

  const { event } = ctx

  try {
    // 1. PreToolUse：会话身份注入 + 写前判定
    if (event === 'PreToolUse' || event === 'pre_tool') {
      const injection = injectTrustedSession(ctx.toolName, ctx.toolInput, ctx.sessionId)
      const result = await evaluatePreflight(ctx)
      const decision = result?.permissionDecision || (result?.allowed ? 'allow' : 'deny')

      const hookOutput = {
        hookEventName: 'PreToolUse',
        permissionDecision: decision,
        permissionDecisionReason: result?.reason || '',
      }
      if (injection.rewritten) hookOutput.updatedInput = injection.input

      return {
        exitCode: decision === 'deny' ? 2 : 0,
        stdout: JSON.stringify({ hookSpecificOutput: hookOutput }),
      }
    }

    // 2. Stop：收尾拦截（未验证 / 证据过期 / 验后又改）
    if (event === 'Stop' || event === 'stop') {
      const stopRes = await evaluateStop(ctx)
      if (!stopRes.allowed && stopRes.blocking) return stopBlockResult(stopRes.message)
      return { exitCode: 0, stdout: JSON.stringify({ allowed: true }) }
    }

    // 3. UserPromptSubmit：注入权威 session_id 与开卡引导
    if (event === 'UserPromptSubmit' || event === 'user_prompt_submit') {
      return {
        exitCode: 0,
        stdout: JSON.stringify({
          hookSpecificOutput: {
            hookEventName: 'UserPromptSubmit',
            additionalContext: buildUserPromptContext(ctx),
          },
        }),
      }
    }

    // 4. 明确的未知事件（SessionStart 等）：不是工具调用，放行以免打断宿主
    return { exitCode: 0, stdout: JSON.stringify({ allowed: true }) }
  } catch (e) {
    // 事件处理本身抛错：按事件类型返回可用的 deny 形状
    if (event === 'Stop' || event === 'stop') {
      return stopBlockResult(`[Carlos 阻断] 收尾判定内部异常 (${e?.message || e})，fail-closed 拦截。`)
    }
    return denyResult(`[Carlos 阻断] 事件处理内部异常 (${e?.message || e})，fail-closed 拦截。`)
  }
}

/**
 * 从原始 stdin 文本得到响应（纯函数，便于单测）。
 * 空输入与非 JSON 输入一律 deny —— 钩子被调用却没有可解析载荷，说明链路已坏，不能放行。
 */
export async function handleRawText(rawText) {
  const text = typeof rawText === 'string' ? rawText.trim() : ''
  if (!text) return denyResult('[Carlos 阻断] 钩子未收到任何载荷（stdin 为空），fail-closed 拦截。')

  let payload
  try {
    payload = JSON.parse(text)
  } catch (e) {
    return denyResult(`[Carlos 阻断] 钩子输入不是合法 JSON (${e?.message || e})，fail-closed 拦截。`)
  }
  return handlePayload(payload)
}

async function readStdin() {
  return new Promise((resolve) => {
    let data = ''
    const timer = setTimeout(() => resolve(data), 5000)
    process.stdin.setEncoding('utf8')
    process.stdin.on('data', (c) => { data += c })
    process.stdin.on('end', () => { clearTimeout(timer); resolve(data) })
    process.stdin.on('error', () => { clearTimeout(timer); resolve(data) })
  })
}

async function main() {
  let res
  try {
    const rawText = await readStdin()
    res = await handleRawText(rawText)
  } catch (e) {
    // 顶层异常：必须 deny + exit 2（以前 exit 0 等于静默放行一切）
    res = denyResult(`[Carlos 阻断] 钩子顶层异常 (${e?.message || e})，fail-closed 拦截。`)
  }
  if (res && res.stdout) process.stdout.write(res.stdout + '\n')
  process.exit(typeof res?.exitCode === 'number' ? res.exitCode : 2)
}

if (process.argv[1] && process.argv[1].endsWith('hook.mjs')) {
  main()
}