// 写前快照（文件级、无需 git、无需任务卡）。
//
// 解决的现实问题：用户的主要项目不是 git 仓库，现有 snapshotFiles 又只在带卡的派发流程里调用，
// 于是普通 build 会话的改动没有任何还原依据。这里在"工具写入前"为每个文件在每一轮
// 只留一份改动前原貌（新建文件只记"新建"），并设数量与体积上限，超限淘汰最旧。
//
// 边界：
//   · 只复制、不删除、不还原——还原只给计划（restorePlan），由人确认后手工执行；
//   · 单文件超过 5MB 不留快照（记 skipped），避免把大文件塞满磁盘；
//   · 全部尽力而为：失败返回 {skipped:'error'}，绝不抛错、不阻塞写入。
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { judgeHome, safeId } from './home.js'
import { pathKey } from './paths.js'
import { isSecretBearingPath, hasSecretContent } from '../secret-paths.js'
import { inspectReadTarget } from '../read-guard.js'

export const LIMITS = Object.freeze({ maxFileBytes: 5 * 1024 * 1024, maxEntries: 200, maxTotalBytes: 100 * 1024 * 1024 })

function snapDir(sid, env) {
  return path.join(judgeHome(env), 'snap', safeId(sid))
}

function manifestFile(sid, env) {
  return path.join(snapDir(sid, env), 'manifest.jsonl')
}

/** 读取清单（坏行跳过）。 */
export function readManifest(sid, env = process.env) {
  try {
    const out = []
    for (const line of fs.readFileSync(manifestFile(sid, env), 'utf8').split('\n').filter(Boolean)) {
      try { out.push(JSON.parse(line)) } catch { /* 跳过 */ }
    }
    return out
  } catch {
    return []
  }
}

function writeManifest(sid, entries, env) {
  const file = manifestFile(sid, env)
  const tmp = file + '.' + process.pid + '.tmp'
  fs.writeFileSync(tmp, entries.map((e) => JSON.stringify(e)).join('\n') + (entries.length ? '\n' : ''), 'utf8')
  fs.renameSync(tmp, file)
}

function prune(sid, entries, env) {
  let list = entries.slice()
  let total = list.reduce((n, e) => n + (e.bytes || 0), 0)
  while (list.length > LIMITS.maxEntries || total > LIMITS.maxTotalBytes) {
    const old = list.shift()
    if (!old) break
    total -= old.bytes || 0
    if (old.backup) {
      try { fs.rmSync(old.backup, { force: true }) } catch { /* 忽略 */ }
    }
  }
  return list
}

/**
 * 写前留快照。同一文件在同一轮只留第一份。
 * @returns {{kind: 'new'|'saved'|'dup', entry?: object} | {skipped: string}}
 */
export function preImage(sid, absPath, { turn = 0, env = process.env } = {}) {
  try {
    const manifest = readManifest(sid, env)
    const key = pathKey(absPath)
    const dup = manifest.find((e) => e.turn === turn && pathKey(e.orig) === key)
    if (dup) return { kind: 'dup', entry: dup }

    if (isSecretBearingPath(absPath)) return { skipped: 'secret_path' }

    fs.mkdirSync(snapDir(sid, env), { recursive: true })
    let st
    try { st = fs.lstatSync(absPath) } catch { st = null }
    const ts = new Date().toISOString()
    if (!st) {
      const entry = { ts, turn, orig: absPath, backup: null, created: true, bytes: 0 }
      writeManifest(sid, prune(sid, [...manifest, entry], env), env)
      return { kind: 'new', entry }
    }
    if (!st.isFile() || st.isSymbolicLink()) return { skipped: 'not_file' }
    if (typeof st.nlink === 'number' && st.nlink > 1) return { skipped: 'hard_link' }
    if (st.size > LIMITS.maxFileBytes) return { skipped: 'too_big' }

    const buf = fs.readFileSync(absPath)
    if (hasSecretContent(buf)) return { skipped: 'secret_content' }

    const sha = createHash('sha256').update(buf).digest('hex')
    const backup = path.join(snapDir(sid, env), Date.now() + '-' + sha.slice(0, 8) + '.bak')
    fs.writeFileSync(backup, buf)
    const entry = { ts, turn, orig: absPath, backup, created: false, sha, bytes: buf.length }
    writeManifest(sid, prune(sid, [...manifest, entry], env), env)
    return { kind: 'saved', entry }
  } catch {
    return { skipped: 'error' }
  }
}

/** 找某文件在某一轮的改动前快照（没有返回 null）。 */
export function findPreImage(sid, absPath, turn, env = process.env) {
  const key = pathKey(absPath)
  return readManifest(sid, env).find((e) => e.turn === turn && pathKey(e.orig) === key) || null
}

/**
 * 把「合法备份路径」限定在 judge 家目录的 snap 子树内。
 *
 * 背景：manifest 是落盘数据，可以被外部改写。旧实现只校验「存在 + 普通文件 + sha 匹配」，
 * 于是把 `entry.backup` 改成 `C:\\Users\\...\\secret.txt` 并附上真实 sha，就能借
 * `readPreImageText` 把任意文件读回（T24 之前用假 sha 测，恰好因为 sha 不匹配而“通过”）。
 * 这里用 realpath 做包含校验：链接/junction/`..` 逃逸都会在真实路径上暴露。
 */
function withinJudgeSnapRoot(backupPath, env) {
  const root = path.join(judgeHome(env), 'snap')
  let rootReal
  try {
    rootReal = fs.realpathSync.native(root)
  } catch {
    return null // snap 根不存在 → 不可能有任何合法备份
  }
  let real
  try {
    real = fs.realpathSync.native(backupPath)
  } catch {
    return null
  }
  const rel = path.relative(rootReal, real)
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null
  // 合法布局是 snap/<safeId(sid)>/<file>：至少两段，不把 snap 根下的散文件当快照。
  const parts = rel.split(path.sep).filter(Boolean)
  if (parts.length < 2) return null
  return real
}

/** 读取快照文本（失败返回 null）。未提供有效 sha 摘要、路径越界或正文含密时一律 null。 */
export function readPreImageText(entry, env = process.env) {
  try {
    if (!entry || !entry.backup) return null
    const backupPath = path.resolve(entry.backup)
    // 包含校验先于任何读取：必须在 judge 家目录的 snap 子树内（realpath 判定）
    const real = withinJudgeSnapRoot(backupPath, env)
    if (!real) return null
    const st = fs.lstatSync(real)
    if (!st.isFile() || st.isSymbolicLink() || (typeof st.nlink === 'number' && st.nlink > 1)) {
      return null
    }
    const buf = fs.readFileSync(real)
    if (entry.sha) {
      const actualSha = createHash('sha256').update(buf).digest('hex')
      if (actualSha !== entry.sha) return null
    }
    if (hasSecretContent(buf)) return null
    return buf.toString('utf8')
  } catch {
    return null
  }
}

/**
 * 还原计划（只列清单，绝不自动执行）：每个文件取其最早一份快照。
 */
export function restorePlan(sid, env = process.env) {
  const seen = new Set()
  const plan = []
  for (const e of readManifest(sid, env)) {
    const key = pathKey(e.orig)
    if (seen.has(key)) continue
    seen.add(key)
    plan.push({ file: e.orig, action: e.created ? '删除新建文件' : '恢复为改动前内容', backup: e.backup || null, ts: e.ts })
  }
  return plan
}
