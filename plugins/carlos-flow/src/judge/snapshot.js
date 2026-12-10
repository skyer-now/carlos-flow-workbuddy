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
import { isSecretForWrite } from '../secret-write.js'
import { redactCredentials } from '../redact.js'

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

    fs.mkdirSync(snapDir(sid, env), { recursive: true })
    let st
    try { st = fs.statSync(absPath) } catch { st = null }
    const ts = new Date().toISOString()
    if (!st) {
      const entry = { ts, turn, orig: absPath, backup: null, created: true, bytes: 0 }
      writeManifest(sid, prune(sid, [...manifest, entry], env), env)
      return { kind: 'new', entry }
    }
    if (!st.isFile()) return { skipped: 'not_file' }
    if (st.size > LIMITS.maxFileBytes) return { skipped: 'too_big' }
    // 写前快照同样受安全防线约束（2026-12-10 回归修复）：
    //   · 凭据文件（.env / *.key / id_rsa …）绝不复制副本；
    //   · 硬链接（nlink>1）指向别处，复制等于绕过权限边界；
    //   · 正文含凭据时也不落盘，避免快照变成泄露源。
    if (isSecretForWrite(absPath)) return { skipped: 'credential' }
    if (typeof st.nlink === 'number' && st.nlink > 1) return { skipped: 'hardlink' }

    const buf = fs.readFileSync(absPath)
    if (redactCredentials(buf.toString('utf8')) !== buf.toString('utf8')) return { skipped: 'secret_content' }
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

/** 读取快照文本（失败返回 null）。 */
export function readPreImageText(entry, env = process.env) {
  // 读回必须同时过三道关（2026-12-10 回归修复）：
  //   1) 备份路径必须落在 judge/snap/<sid>/ 子树内（realpath 判定，链接逃逸同样拒绝）；
  //   2) 内容 sha256 必须与清单记录一致（防止伪造/篡改备份）；
  //   3) 任何异常一律返回 null，绝不回退成"直接读文件"。
  try {
    if (!entry || typeof entry.backup !== 'string' || !entry.backup) return null
    const snapRoot = path.resolve(judgeHome(env), 'snap')
    const realBackup = fs.realpathSync(entry.backup)
    const realRoot = fs.realpathSync(snapRoot)
    const rel = path.relative(realRoot, realBackup)
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null
    // 必须落在 snap/<sid>/ 里，不接受 snap 根下的散文件
    if (!rel.includes(path.sep)) return null
    const buf = fs.readFileSync(realBackup)
    const sha = createHash('sha256').update(buf).digest('hex')
    if (!entry.sha || sha !== entry.sha) return null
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
