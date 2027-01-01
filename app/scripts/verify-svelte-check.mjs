#!/usr/bin/env node
/**
 * svelte-check gate. The app carries inherited type errors, so this compares each file with the
 * counts in svelte-check-baseline.json: no file may get more errors, and no new file may have any.
 *
 *   node app/scripts/verify-svelte-check.mjs            check
 *   node app/scripts/verify-svelte-check.mjs --update   lower the baseline after fixing errors
 *
 * Build the workspace packages first (see .github/workflows/quality.yml).
 */
import { spawnSync } from 'node:child_process'
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const APP = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const ROOT = resolve(APP, '..')
const BASELINE = join(APP, 'scripts', 'svelte-check-baseline.json')

// svelte-check exits before a pipe is drained, which cuts off its output. A file gets all of it.
const tmp = mkdtempSync(join(tmpdir(), 'nitorel-svelte-check-'))
const outputPath = join(tmp, 'output.txt')
const outputFile = openSync(outputPath, 'w')
const run = spawnSync(
  'yarn',
  ['-s', 'svelte-check', '--output', 'machine-verbose', '--threshold', 'error'],
  {
    cwd: APP,
    stdio: ['ignore', outputFile, 'inherit'],
    shell: process.platform === 'win32'
  }
)
closeSync(outputFile)
const output = readFileSync(outputPath, 'utf8')
rmSync(tmp, { recursive: true, force: true })
if (run.error) throw run.error

const counts = {}
const messages = {}
let completed = false
for (const line of output.split('\n')) {
  if (/^\d+ COMPLETED /.test(line)) completed = true
  const json = /^\d+ (\{.*\})\s*$/.exec(line)?.[1]
  if (!json) continue
  const item = JSON.parse(json)
  if (item.type !== 'ERROR') continue
  const file = relative(ROOT, resolve(APP, item.filename)).split(sep).join('/')
  counts[file] = (counts[file] ?? 0) + 1
  ;(messages[file] ??= []).push(
    `  ${file}:${item.start.line + 1} ${item.message.split('\n')[0].slice(0, 200)}`
  )
}
if (!completed) {
  console.error(output.slice(-4000))
  console.error('svelte-check did not finish.')
  process.exit(2)
}

const total = (map) => Object.values(map).reduce((sum, n) => sum + n, 0)

if (process.argv.includes('--update')) {
  const sorted = Object.fromEntries(Object.entries(counts).sort(([a], [b]) => (a < b ? -1 : 1)))
  writeFileSync(BASELINE, `${JSON.stringify(sorted, null, 2)}\n`)
  console.log(`Baseline saved: ${total(sorted)} errors in ${Object.keys(sorted).length} files.`)
  process.exit(0)
}

const baseline = JSON.parse(readFileSync(BASELINE, 'utf8'))
const worse = Object.keys(counts).filter((file) => counts[file] > (baseline[file] ?? 0))
console.log(`svelte-check: ${total(counts)} errors, baseline ${total(baseline)}.`)
if (worse.length) {
  for (const file of worse) {
    console.error(`\n${file}: ${counts[file]} errors, baseline ${baseline[file] ?? 0}`)
    console.error(messages[file].join('\n'))
  }
  console.error('\nsvelte-check gate: FAIL (new errors in the files above).')
  process.exit(1)
}
if (total(counts) < total(baseline)) {
  console.log('Fewer errors than the baseline: run with --update to keep it that way.')
}
console.log('svelte-check gate: PASS (no new errors).')
