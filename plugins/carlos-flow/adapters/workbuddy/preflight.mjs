// adapters/workbuddy/preflight.mjs — 写前判定与宿主 ask 降级对接
//
// 职责（v3.7.25-wb.1 加固）：
// 1. 复用共享核心（src/state.js, src/card.js, src/dispatch.js）读取当前会话状态与卡片定义
// 2. 检查写文件操作：
//    - 无卡/卡未生效：受控项目（Git 仓库）坚决阻断（deny）；非受控临时目录的**日常文档**放行
//    - 有卡：写入目标必须严格落在 card.scope + card.new_files 内，越界即 deny
// 3. 检查 Shell 命令：
//    - 解析重定向（>、>>、tee、Out-File/Set-Content/Add-Content/New-Item）的写目标，
//      与写工具走**同一套** scope + new_files 校验（以前一条 `echo x > f` 就能绕过范围）
//    - 危险命令走 WorkBuddy 原生 ask 单次确认
// 4. 敏感配置写入（.workbuddy/ .claude/ .git/ .codebuddy/ .env 等）**任何情况下都不直接放行**：
//    即使没有任务卡、即使不是 Git 仓库，也返回 ask 触发原生确认。
// 5. fail-closed：状态读取异常、路径无法解析、范围校验自身失败、命令无法解析/分类失败，
//    一律 deny —— 绝不因为“没看懂”而放行。

import path from 'node:path'
import fs from 'node:fs'
import { loadState } from '../../src/state.js'
import { realTargetPath } from '../../src/card.js'
import { enforceScope } from '../../src/dispatch.js'
import { classifyImpact, decideAction } from '../../src/judge/impact-decision.js'
import {
  isWriteTool,
  isShellTool,
  extractWriteTargets,
  extractShellCommand,
  extractShellWriteTargets,
} from './host.mjs'

// 宿主 / 工具链的配置与凭据目录：写进去等于改门禁本身或泄露凭据，必须人工确认。
const SENSITIVE_CONFIG_DIRS = new Set([
  '.workbuddy', '.codebuddy', '.claude', '.cindy', '.carlos-flow', '.cursor', '.codex',
  '.git', '.vscode', '.idea', '.github',
])
const SENSITIVE_CONFIG_FILES = new Set([
  '.env', '.npmrc', '.mcp.json', '.gitconfig', 'settings.json', 'credentials', 'credentials.json',
  'id_rsa', 'id_ed25519',
])

const deny = (reason) => ({ allowed: false, permissionDecision: 'deny', reason })
const ask = (reason) => ({ allowed: false, permissionDecision: 'ask', reason })
const allow = (reason) => ({ allowed: true, permissionDecision: 'allow', reason })

/**
 * 判断路径是否落在敏感配置位置（目录段或文件名命中）。
 * 只看路径结构，不做 IO：即使目标尚不存在也必须能判定。
 */
export function isSensitiveConfigPath(p) {
  try {
    const norm = String(p || '').replace(/\\/g, '/').toLowerCase()
    if (!norm) return false
    const parts = norm.split('/').filter(Boolean)
    if (parts.length === 0) return false
    const base = parts[parts.length - 1]
    if (SENSITIVE_CONFIG_FILES.has(base)) return true
    if (/^\.env\./.test(base)) return true
    if (base.endsWith('.pem') || base.endsWith('.key')) return true
    return parts.slice(0, -1).some((seg) => SENSITIVE_CONFIG_DIRS.has(seg))
  } catch {
    // 判定失败按敏感处理：宁可多问一次，不可静默放行
    return true
  }
}

/**
 * 判断指定目录是否为 Git 仓库（受控目录）。
 * 返回三态：true=受控 / false=确认非受控 / null=无法判定（IO 异常 → 调用方按 deny 处理）。
 */
export function isControlledWorkspace(cwd) {
  try {
    let cur = path.resolve(cwd || process.cwd())
    for (let i = 0; i < 10; i++) {
      if (fs.existsSync(path.join(cur, '.git'))) return true
      const parent = path.dirname(cur)
      if (parent === cur) break
      cur = parent
    }
    return false
  } catch {
    return null
  }
}

/** 把任意写目标解析成「项目根相对路径」；越界/无法解析时返回 { error }。 */
function resolveTargets(targets, cwd, scopeRoot) {
  const rootReal = realTargetPath(scopeRoot)
  if (rootReal.error) return { error: `项目根无法解析真实路径: ${rootReal.error}` }
  const rels = []
  for (const rawTarget of targets) {
    const absTarget = path.isAbsolute(rawTarget) ? rawTarget : path.resolve(cwd, rawTarget)
    const targetReal = realTargetPath(absTarget)
    if (targetReal.error) return { error: `目标路径无法解析真实路径: ${rawTarget} (${targetReal.error})` }
    const rel = path.relative(rootReal.path, targetReal.path)
    if (rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) {
      return { error: `目标路径超出任务卡登记的项目根范围: ${rawTarget}` }
    }
    rels.push(rel.replace(/\\/g, '/'))
  }
  return { rels }
}

/** 对一组「项目根相对路径」执行 scope + new_files 校验；任何不确定都返回 deny 结果。 */
function checkScope(card, scopeRoot, rels, rawTargets) {
  const allowedSet = [
    ...(Array.isArray(card.scope) ? card.scope : []),
    ...(Array.isArray(card.new_files) ? card.new_files : []),
  ]
  let res
  try {
    res = enforceScope(allowedSet, scopeRoot, rels)
  } catch (e) {
    return deny(`[Carlos 阻断] 范围校验自身异常 (${e?.message || e})，fail-closed 拦截。`)
  }
  if (!res || res.ok !== true) {
    const violations = Array.isArray(res?.violations) ? res.violations : []
    if (violations.length > 0) {
      return deny(`[Carlos 越界拦截] 拟修改文件超出任务卡范围: ${violations.join(', ')}`)
    }
    // ok!==true 但没有逐条 violations：这是「校验没完成」，不是「没有越界」
    return deny(`[Carlos 阻断] 范围校验未完成（${res?.message || 'unknown'}），fail-closed 拦截: ${rawTargets.join(', ')}`)
  }
  return null
}

/** 写目标统一判定（写工具与 shell 重定向共用）。 */
function judgeWriteTargets(ctx, targets, label) {
  const { sessionId, cwd } = ctx
  const sensitive = targets.filter((t) => isSensitiveConfigPath(t))
  if (sensitive.length > 0) {
    return ask(`[Carlos 确认] ${label}命中敏感配置路径（${sensitive.join(', ')}），需你本人确认后才能写入。`)
  }

  let state
  try {
    state = loadState(sessionId)
  } catch (e) {
    return deny(`[Carlos 阻断] 会话状态读取失败 (${e?.message || e})，fail-closed 拦截写入。`)
  }

  const card = state && state.card
  const isControlled = isControlledWorkspace(cwd)
  if (isControlled === null) return deny('[Carlos 阻断] 无法判定工作区是否受控（IO 异常），fail-closed 拦截写入。')

  const hasScope = !!(card && Array.isArray(card.scope) && card.scope.length > 0)
  if (!hasScope) {
    if (isControlled) {
      return deny(`[Carlos 阻断] 当前工作区为受控项目，但会话尚未开立或补齐 Carlos 任务卡，禁止写入普通文件。请先使用 $门禁 或 carlos_task 开卡。`)
    }
    // 非受控临时目录：日常文档放行（敏感配置已在上面 ask 掉了）
    return allow('非受控工作区，无卡放行日常写入')
  }

  const scopeRoot = path.resolve(card.env?.project || cwd)
  const resolved = resolveTargets(targets, cwd, scopeRoot)
  if (resolved.error) return deny(`[Carlos 阻断] ${resolved.error}`)
  const violation = checkScope(card, scopeRoot, resolved.rels, targets)
  if (violation) return violation
  return allow('在任务卡合法授权范围内，放行写入')
}

/**
 * 执行写前校验逻辑（永不抛错：顶层异常一律 deny）。
 */
export async function evaluatePreflight(ctx) {
  try {
    return await evaluatePreflightInner(ctx || {})
  } catch (e) {
    return deny(`[Carlos 阻断] 写前判定内部异常 (${e?.message || e})，fail-closed 拦截。`)
  }
}

async function evaluatePreflightInner(ctx) {
  const { toolName, toolInput } = ctx

  // 1. 写文件操作
  if (isWriteTool(toolName)) {
    const targets = extractWriteTargets(toolName, toolInput)
    if (targets.length === 0) {
      return deny(`[Carlos 阻断] 未能从 ${toolName} 解析出合法写入目标路径，按安全门禁拦截。`)
    }
    return judgeWriteTargets(ctx, targets, `写工具 ${toolName} `)
  }

  // 2. Shell 执行操作
  if (isShellTool(toolName)) {
    const cmd = extractShellCommand(toolName, toolInput)
    if (typeof cmd !== 'string' || cmd.trim() === '') {
      return deny(`[Carlos 阻断] 无法从 ${toolName} 解析出可判定命令文本，fail-closed 拦截。`)
    }

    // 2a. 先看这条命令会不会写文件（重定向 / tee / 写 cmdlet）
    let shellTargets
    try {
      shellTargets = extractShellWriteTargets(cmd)
    } catch (e) {
      return deny(`[Carlos 阻断] 命令写入目标解析异常 (${e?.message || e})，fail-closed 拦截。`)
    }
    if (shellTargets.length > 0) {
      const verdict = judgeWriteTargets(ctx, shellTargets, '命令写入目标')
      if (!verdict.allowed) {
        return {
          ...verdict,
          reason: `${verdict.reason}（命令: ${cmd}）`,
        }
      }
      return verdict
    }

    // 2b. 不写文件：按危险评级决定是否 ask
    let impact
    try {
      impact = classifyImpact({ tool: toolName, input: toolInput, cwd: ctx.cwd })
    } catch (e) {
      return deny(`[Carlos 阻断] 命令风险评级失败 (${e?.message || e})，fail-closed 拦截。`)
    }
    if (!impact || typeof impact.level !== 'string') {
      return deny('[Carlos 阻断] 命令风险评级未给出结论，fail-closed 拦截。')
    }

    let decision
    try {
      decision = decideAction({ impactLevel: impact.level })
    } catch (e) {
      return deny(`[Carlos 阻断] 风险动作判定失败 (${e?.message || e})，fail-closed 拦截。`)
    }
    if (decision && (decision.action === 'confirm' || impact.level >= 3 || impact.level === 'I3' || impact.level === 'I4' || impact.level === 'UNKNOWN')) {
      return ask(`[Carlos 风险提醒] 检测到高风险命令 (${impact.level}: ${impact.reason})，请确认是否允许执行: ${cmd}`)
    }

    return allow('命令安全评级通过，放行执行')
  }

  // 3. 其它只读/无害工具默认放行
  return allow('只读/无害工具，放行')
}