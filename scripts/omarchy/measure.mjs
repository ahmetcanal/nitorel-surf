import { readFileSync, readdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { performance } from 'node:perf_hooks'
import { setTimeout as sleep } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'

export function parseStat(line) {
  const end = line.lastIndexOf(')')
  const start = line.indexOf('(')
  const fields = line.slice(end + 2).trim().split(/\s+/)
  const pid = Number(line.slice(0, start).trim())
  const ppid = Number(fields[1])
  const ticks = Number(fields[11]) + Number(fields[12])
  const started = fields[19]
  if (start < 0 || end < start || !Number.isInteger(pid) || !Number.isInteger(ppid) || !Number.isFinite(ticks) || !/^\d+$/.test(started ?? '')) throw new Error('Invalid process stat')
  return { pid, ppid, ticks, started, name: line.slice(start + 1, end) }
}

export function descendants(rows, root) {
  const byParent = new Map()
  for (const row of rows) {
    const children = byParent.get(row.ppid) ?? []
    children.push(row)
    byParent.set(row.ppid, children)
  }
  const first = rows.find(row => row.pid === root)
  if (!first) return []
  const queue = [first], seen = new Set([root])
  for (let i = 0; i < queue.length; i++) {
    for (const child of byParent.get(queue[i].pid) ?? []) {
      if (!seen.has(child.pid)) { seen.add(child.pid); queue.push(child) }
    }
  }
  return queue
}

// A process can exit between listing /proc and reading it; only that race is ignored.
const isGone = (error) => error?.code === 'ENOENT' || error?.code === 'ESRCH'

function snapshot(root) {
  const rows = []
  for (const pid of readdirSync('/proc').filter(x => /^\d+$/.test(x))) {
    try { rows.push(parseStat(readFileSync(`/proc/${pid}/stat`, 'utf8'))) } catch (error) { if (!isGone(error)) throw error }
  }
  return descendants(rows, root)
}

function memory(row) {
  try {
    const stat = parseStat(readFileSync(`/proc/${row.pid}/stat`, 'utf8'))
    if (stat.started !== row.started) return { rssKiB: null, pssKiB: null }
    const status = readFileSync(`/proc/${row.pid}/status`, 'utf8')
    const rss = status.match(/^VmRSS:\s+(\d+)\s+kB/m)
    let pss = null
    try { pss = readFileSync(`/proc/${row.pid}/smaps_rollup`, 'utf8').match(/^Pss:\s+(\d+)\s+kB/m) } catch (error) { if (!isGone(error) && error?.code !== 'EACCES') throw error }
    return { rssKiB: rss ? Number(rss[1]) : null, pssKiB: pss ? Number(pss[1]) : null }
  } catch (error) {
    if (!isGone(error)) throw error
    return { rssKiB: null, pssKiB: null }
  }
}

export function summarize(before, after, elapsed, hz) {
  const previous = new Map(before.map(row => [row.pid, row]))
  return after.map(row => {
    const old = previous.get(row.pid)
    const cpuPercent = old && old.started === row.started && row.ticks >= old.ticks
      ? Math.round((row.ticks - old.ticks) / hz / elapsed * 1000) / 10 : null
    return { pid: row.pid, role: row === after[0] ? 'root' : /^surf-backend/.test(row.name) ? 'backend' : 'child', cpuPercent, rssKiB: row.rssKiB, pssKiB: row.pssKiB }
  })
}

export function processChurn(before, after) {
  const identity = row => `${row.pid}:${row.started}`
  const previous = new Set(before.map(identity)), current = new Set(after.map(identity))
  return {
    started: after.filter(row => !previous.has(identity(row))).length,
    exited: before.filter(row => !current.has(identity(row))).length
  }
}

async function main() {
  const [pid, duration = '5', ...extra] = process.argv.slice(2)
  const root = Number(pid), seconds = Number(duration)
  if (process.platform !== 'linux' || !/^\d+$/.test(pid ?? '') || !Number.isSafeInteger(root) || root < 2 || !Number.isFinite(seconds) || seconds < 1 || seconds > 60 || extra.length) throw new Error('Usage (Linux): node measure.mjs ROOT_PID [1-60 seconds]')
  const hz = Number(execFileSync('getconf', ['CLK_TCK'], { encoding: 'utf8' }).trim())
  if (!(hz > 0)) throw new Error('Invalid CLK_TCK')
  const before = snapshot(root)
  if (!before.length) throw new Error('Root process not found')
  const start = performance.now()
  await sleep(seconds * 1000)
  const after = snapshot(root)
  const elapsed = (performance.now() - start) / 1000
  if (!after.length || after[0].started !== before[0].started) throw new Error('Root exited or PID reused during sample')
  const processes = summarize(before, after.map(row => ({ ...row, ...memory(row) })), elapsed, hz)
  const totals = Object.fromEntries(['cpuPercent', 'rssKiB', 'pssKiB'].map(key => {
    const values = processes.map(row => row[key]).filter(value => value !== null)
    return [key, { sum: values.length ? Math.round(values.reduce((a, b) => a + b, 0) * 10) / 10 : null, measured: values.length, total: processes.length }]
  }))
  console.log(JSON.stringify({ elapsedSeconds: Math.round(elapsed * 1000) / 1000, processCount: processes.length, backendPresent: processes.some(row => row.role === 'backend'), churn: processChurn(before, after), totals, processes }, null, 2))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1 })
}
