import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { customizationOrigin, sanitizeSiteCustomizations, siteCustomizationForUrl, siteCssForDocument, emptySiteCustomization, SITE_CODE_MAX } from '../../packages/types/src/siteCustomization.ts'
const rule = { css:'body{color:red}', js:'document.changed = true', cssEnabled:true, jsEnabled:true }
const clean = { ...rule, jsEnabled:false }
const rules = {'https://example.com':rule}
test('only exact HTTP(S) origin, not subdomain/port/protocol or privileged pages', () => {
  assert.equal(customizationOrigin('https://EXAMPLE.com:443/a?q=1'), 'https://example.com')
  assert.deepEqual(siteCustomizationForUrl(rules,true,'https://example.com/page'), clean)
  for (const url of ['https://sub.example.com','https://example.com:444','http://example.com','surf://surf/notebook','file:///tmp/x','https://a:b@example.com','data:text/html,x']) assert.equal(siteCustomizationForUrl(rules,true,url),null)
})
test('CSS opt-in and global stop; JS text preserved but execution disabled', () => {
  assert.equal(siteCustomizationForUrl(rules,false,'https://example.com'),null)
  assert.equal(siteCustomizationForUrl({'https://example.com':{...rule,cssEnabled:false}},true,'https://example.com'),null)
  assert.deepEqual(sanitizeSiteCustomizations(rules),{'https://example.com':clean})
  assert.equal(emptySiteCustomization().jsEnabled,false)
})
test('reject malformed, oversized, noncanonical or prototype keys', () => {
  const raw = JSON.parse('{"__proto__":{},"https://example.com/path":{},"surf://surf":{}}')
  raw['https://too-big.test'] = {...rule,css:'x'.repeat(SITE_CODE_MAX+1)}
  raw['https://valid.test'] = {...rule,jsEnabled:'true'}
  assert.deepEqual(sanitizeSiteCustomizations(raw),{'https://valid.test':clean})
  assert.equal(Object.keys(sanitizeSiteCustomizations(Object.fromEntries(Array.from({length:80},(_,i)=>[`https://s${i}.test`,rule])))).length,50)
})
test('document guard rejects cross-origin navigation, subframes and privileged URLs', () => {
  const payload={origin:'https://example.com',css:rule.css}
  assert.equal(siteCssForDocument(payload,'https://example.com/path',true),rule.css)
  for (const url of ['https://wrong.test','http://example.com','https://example.com:444','https://user:pass@example.com','file:///tmp/test','surf://surf/notebook']) assert.equal(siteCssForDocument(payload,url,true),null)
  assert.equal(siteCssForDocument(payload,'https://example.com',false),null)
})
test('CSS is opaque text, not script; malformed and oversized messages rejected', () => {
  const css='"; document.changed = true; //'
  const url='https://example.com'
  assert.equal(siteCssForDocument({origin:url,css},url,true),css)
  for (const payload of [null, [], {origin:url,css:42}, {origin:url,css:' '}, {origin:url,css:'x'.repeat(SITE_CODE_MAX+1)}]) assert.equal(siteCssForDocument(payload,url,true),null)
})
test('main sends data only to eligible normal views; preload consumes data only in its own document', () => {
  const read=p=>readFileSync(new URL(p,import.meta.url),'utf8')
  const main=read('../src/main/siteCustomization.ts')
  const preload=read('../src/preload/webcontents.ts')
  const policy=read('../../packages/types/src/siteCustomization.ts')
  assert.match(main,/eligibleViews\.has/)
  assert.match(main,/persist:horizon/)
  assert.match(main,/contents\.send\(SITE_STYLE_CHANNEL/)
  assert.doesNotMatch(main+policy,/executeJavaScript|new Function|siteScriptSource|siteStyleSource/)
  assert.match(preload,/siteCssForDocument\(\s*payload,\s*window\.location\.href,\s*process\.isMainFrame\s*\)/)
  assert.match(preload,/style\.textContent = css/)
})
