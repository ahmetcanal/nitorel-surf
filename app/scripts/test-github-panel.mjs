import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { GITHUB_VIEWS, isGitHubUrl, normalizeGitHubRepo, normalizeGitHubRepos, repoPullsUrl, loadGitHubRepos } from '../src/renderer/Core/stores/githubPanel.ts'
const read = p => readFileSync(new URL(p, import.meta.url), 'utf8')
test('GitHub views use only official HTTPS origin and native filters', () => {
  assert.ok(GITHUB_VIEWS.every(v => isGitHubUrl(v.url)))
  assert.equal(new URL(GITHUB_VIEWS[0].url).searchParams.get('q'), 'is:open is:pr author:@me')
  assert.match(new URL(GITHUB_VIEWS[1].url).searchParams.get('q'), /user-review-requested:@me/)
  assert.match(new URL(GITHUB_VIEWS[2].url).searchParams.get('q'), /status:failure/)
  assert.equal(GITHUB_VIEWS[3].url, 'https://github.com/notifications')
})
test('origin rejects spoofing, credentials, ports and other protocols', () => {
  for (const u of ['https://github.com.evil.test/', 'https://u:p@github.com/', 'https://github.com:444/', 'http://github.com/', 'javascript:alert(1)', null]) assert.equal(isGitHubUrl(u), false)
})
test('repo validation accepts slug or exact root URL only', () => {
  assert.equal(repoPullsUrl('chaoticbrainst-stack/nitorel-surf'), 'https://github.com/chaoticbrainst-stack/nitorel-surf/pulls')
  assert.equal(normalizeGitHubRepo('https://github.com/Owner/Repo/'), 'Owner/Repo')
  for (const v of ['owner/..', 'owner/.', 'owner/repo/extra', 'https://evil.test/owner/repo', 'https://github.com/owner/repo?q=x', 'owner/repo#x', 'owner/%2e%2e']) assert.equal(repoPullsUrl(v), null)
})
test('saved repo views deduplicate and limit entries; corrupt storage is safe', () => {
  assert.deepEqual(normalizeGitHubRepos(['Owner/Repo','owner/repo','bad','Other/Repo']), ['Owner/Repo','Other/Repo'])
  assert.equal(normalizeGitHubRepos(Array.from({length: 30}, (_, i) => `owner/repo${i}`)).length, 20)
  assert.deepEqual(loadGitHubRepos({ getItem: () => '{broken' }), [])
})
test('existing right panel and native tab flow, no new auth or left sidebar', () => {
  const nav = read('../src/renderer/Core/components/NavigationBar/NavigationBar.svelte')
  const sidebar = read('../src/renderer/Core/components/Layout/AppSidebar.svelte')
  const tools = read('../src/renderer/Core/components/Layout/GitHubPanelTools.svelte')
  assert.match(nav, /data-github-sidebar/)
  assert.match(nav, /data-feedcrumb-sidebar/)
  assert.match(sidebar, /<GitHubPanelTools/)
  assert.match(sidebar, /data-feedcrumb-open-tab/)
  assert.match(tools, /navigateToUrl\(target, \{ target: 'sidebar' \}\)/)
  assert.match(tools, /openOrCreate\(url,/)
  assert.doesNotMatch(tools, /executeJavaScript|api\.github\.com|<iframe|setInterval/)
})
