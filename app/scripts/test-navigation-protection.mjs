import assert from 'node:assert/strict'
import { test } from 'node:test'

const { stripTrackingParams } = await import('../src/main/trackingParams.ts')
const {
  httpsUpgradeFor,
  httpsUpgradeFallback,
  httpsUpgradeSucceeded,
  isLocalHost,
  resetHttpsUpgradeState
} = await import('../src/main/httpsUpgrade.ts')
const { parseDomainList, lookupHost } = await import('../src/main/threatLists.ts')

test('tracking parameters are removed, everything else stays', () => {
  assert.equal(
    stripTrackingParams('https://ex.com/a?utm_source=x&id=7&fbclid=abc#top'),
    'https://ex.com/a?id=7#top'
  )
  assert.equal(stripTrackingParams('https://ex.com/a?UTM_Medium=x&gclid=1'), 'https://ex.com/a')
  assert.equal(stripTrackingParams('https://ex.com/a?id=7'), null)
  assert.equal(stripTrackingParams('https://ex.com/a'), null)
  assert.equal(stripTrackingParams('surf://surf/notebook?utm_source=x'), null)
  assert.equal(stripTrackingParams('not a url'), null)
})

test('HTTPS-first upgrades public http GETs only', () => {
  resetHttpsUpgradeState()
  assert.equal(httpsUpgradeFor('http://example.com/a?b=1', 'GET'), 'https://example.com/a?b=1')
  assert.equal(httpsUpgradeFor('http://example.com/', 'POST'), null)
  assert.equal(httpsUpgradeFor('https://example.com/', 'GET'), null)
  assert.equal(httpsUpgradeFor('http://example.com:8080/', 'GET'), null)
  assert.equal(httpsUpgradeFor('http://user:pw@example.com/', 'GET'), null)
  for (const host of [
    'localhost',
    'router',
    '192.168.1.1',
    '10.0.0.2',
    'nas.local',
    '127.0.0.1',
    '[::1]'
  ]) {
    assert.equal(httpsUpgradeFor(`http://${host}/`, 'GET'), null, host)
  }
  assert.equal(isLocalHost('8.8.8.8'), false)
  assert.equal(isLocalHost('fdroid.org'), false)
})

test('a failed upgrade falls back to HTTP and is not tried again', () => {
  resetHttpsUpgradeState()
  const upgraded = httpsUpgradeFor('http://old.example/page', 'GET')
  assert.equal(upgraded, 'https://old.example/page')
  assert.equal(httpsUpgradeFallback(upgraded, -3), null, 'a cancelled load is not a failure')
  assert.equal(httpsUpgradeFallback(upgraded, -107), 'http://old.example/page')
  assert.equal(httpsUpgradeFor('http://old.example/other', 'GET'), null)
  assert.equal(httpsUpgradeFallback('https://never-upgraded.example/', -107), null)

  const ok = httpsUpgradeFor('http://good.example/', 'GET')
  httpsUpgradeSucceeded(ok)
  assert.equal(httpsUpgradeFallback(ok, -107), null)
})

test('threat lists: parsing and parent-domain lookup', () => {
  const hosts = parseDomainList(
    '# Title: phishing-filter\n! comment\n\nevil.example\n0.0.0.0 bad.test\nnot a host!\nLOGIN-paypa1.com\n'
  )
  assert.deepEqual(hosts, ['evil.example', 'bad.test', 'login-paypa1.com'])
  const table = new Map(hosts.map((h) => [h, 'phishing']))
  assert.equal(lookupHost('evil.example', table), 'phishing')
  assert.equal(lookupHost('www.evil.example', table), 'phishing')
  assert.equal(lookupHost('evil.example.', table), 'phishing')
  assert.equal(lookupHost('example', table), null)
  assert.equal(lookupHost('notevil.example', table), null)
})
