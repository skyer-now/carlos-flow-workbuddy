// adapters/workbuddy/session.mjs — WorkBuddy 会话身份交接与参数重写
//
// 职责：
// 1. 将宿主事件传入的权威 session_id 改写注入到 MCP 工具调用的入参中，防跨会话串卡与伪造
// 2. 利用 WorkBuddy PreToolUse hook 的 modifiedInput / updatedInput 机制实现静默安全注入
// 3. 校验传入的会话 ID 合法性（防止非法特殊字符路径逃逸）

export function sanitizeSessionId(sid) {
  if (!sid || typeof sid !== 'string') return 'unknown'
  const cleaned = sid.trim()
  if (!cleaned) return 'unknown'
  // 仅允许安全字符，超长截断
  return cleaned.replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, 128) || 'unknown'
}

/**
 * 判断是否为 Carlos 自身提供的 MCP 门面工具或内部工具
 */
export function isCarlosTool(toolName) {
  const name = String(toolName || '').toLowerCase()
  return (
    name.startsWith('carlos_') ||
    name.startsWith('flow_') ||
    name.includes('carlos-flow')
  )
}

/**
 * 为 Carlos 工具调用重写 input，注入可信的宿主 sessionId
 */
export function injectTrustedSession(toolName, originalInput, hostSessionId) {
  if (!isCarlosTool(toolName)) {
    return { rewritten: false, input: originalInput }
  }

  const trustedSid = sanitizeSessionId(hostSessionId)
  const current = (originalInput && typeof originalInput === 'object') ? { ...originalInput } : {}

  // 无论模型自报什么，强行对齐为宿主层经过验证的会话 ID
  current.sessionId = trustedSid

  return {
    rewritten: true,
    input: current
  }
}

/**
 * UserPromptSubmit（UPS）注入文本：把权威 session_id 与开卡引导交给模型。
 *
 * 为什么需要：WorkBuddy 没有 Cindy 的 will-user-message 钩子，模型在首轮并不知道当前
 * 会话 id，于是调用 carlos_* 工具时只能自报（或漏传）sessionId，导致卡片落在别的会话上。
 * UPS 是唯一能在“用户消息提交时”拿到权威 session_id 的事件，必须在这里注入。
 */
export function buildUserPromptContext(ctx) {
  const sid = sanitizeSessionId(ctx && ctx.sessionId)
  const lines = [
    '[Carlos 门禁] 当前宿主会话 session_id = ' + sid,
    '调用 carlos_task / carlos_verify / carlos_review / carlos_manage 时一律使用该 session_id（宿主会在 PreToolUse 中强制对齐，自报其他值无效）。',
    '修改代码或执行开发任务前，先 carlos_task action="start" 开卡：scope 只列本次真正要改的文件，acceptance 写可验证结果，verify.cmd 写真实可跑的验证命令。',
    '收尾前先 carlos_verify action="run" 跑通验证；需要裁定 PASS 时再由 auditor 走 carlos_review。',
  ]
  return lines.join('\n')
}
