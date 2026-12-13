import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8')

test('focusMainRenderer validates IPC sender', () => {
  const source = read('../src/main/ipcHandlers.ts')
  assert.match(
    source,
    /IPC_EVENTS_MAIN\.focusMainRenderer\.on\(\(event\)\s*=>\s*\{\s*if \(!validateIPCSender\(event\)\) return/
  )
})

test('surfBackend uses execFileSync instead of shell-interpolated execSync', () => {
  const source = read('../src/main/surfBackend.ts')
  assert.doesNotMatch(source, /\bexecSync\b/)
  assert.match(source, /\bexecFileSync\b/)
})

test('surflet CSP does not duplicate script-src directive', () => {
  const source = read('../src/main/surfProtocolHandlers.ts')
  const match = source.match(/const cspPolicy\s*=\s*\n?\s*"([^"]+)"/)
  assert.ok(match, 'cspPolicy declaration not found')
  const scriptSrcMatches = match[1].match(/script-src\b/g) ?? []
  assert.equal(scriptSrcMatches.length, 1)
})

test('clipper settings IPC cannot directly overwrite localFolder', () => {
  const source = read('../src/main/nitorelClipper.ts')
  assert.match(source, /export function setClipperLocalFolder\(/)
  assert.match(source, /Partial<Omit<ClipperSettings, 'localFolder'>>/)
})

test('downloadManager resource actions resolve canonical files against symlinks', () => {
  const source = read('../src/main/downloadManager.ts')
  const matches = source.match(/await resolveContainedFile\(basePath, resource\.path\)/g) ?? []
  assert.equal(matches.length, 2)
})

test('PR label build workflow avoids shell and script injection of branch names', () => {
  const workflow = read('../../.github/workflows/build_on_pr_label.yml')
  assert.doesNotMatch(workflow, /VERSION_TAG=\$\{\{\s*github\.head_ref/)
  assert.doesNotMatch(workflow, /const version = '\$\{\{/)
})
