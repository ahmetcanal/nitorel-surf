import { test } from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { customizationOrigin, sanitizeSiteCustomizations, siteCustomizationForUrl, siteStyleSource, siteScriptSource, emptySiteCustomization, SITE_CODE_MAX } from '../../packages/types/src/siteCustomization.ts'
const rule = { css:'body{color:red}', js:'document.changed = true', cssEnabled:true, jsEnabled:true }
const rules = {'https://example.com':rule}
test('only exact HTTP(S) origin, not subdomain/port/protocol or privileged pages', () => {
  assert.equal(customizationOrigin('https://EXAMPLE.com:443/a?q=1'), 'https://example.com')
  assert.deepEqual(siteCustomizationForUrl(rules,true,'https://example.com/page'), rule)
  for (const url of ['https://sub.example.com','https://example.com:444','http://example.com','surf://surf/notebook','file:///tmp/x','https://a:b@example.com','data:text/html,x']) assert.equal(siteCustomizationForUrl(rules,true,url),null)
})
test('explicit separate opt-in and global emergency stop', () => {
  assert.equal(siteCustomizationForUrl(rules,false,'https://example.com'),null)
  assert.equal(siteCustomizationForUrl({'https://example.com':{...rule,cssEnabled:false,jsEnabled:false}},true,'https://example.com'),null)
  assert.equal(siteCustomizationForUrl({'https://example.com':{...rule,cssEnabled:false,jsEnabled:true}},true,'https://example.com').jsEnabled,true)
  assert.equal(emptySiteCustomization().jsEnabled,false)
})
test('reject malformed, oversized, noncanonical or prototype keys', () => {
  const raw = JSON.parse('{"__proto__":{},"https://example.com/path":{},"surf://surf":{}}')
  raw['https://too-big.test'] = {...rule,css:'x'.repeat(SITE_CODE_MAX+1)}
  raw['https://valid.test'] = {...rule,jsEnabled:'true'}
  assert.deepEqual(sanitizeSiteCustomizations(raw),{'https://valid.test':{...rule,jsEnabled:false}})
  assert.equal(Object.keys(sanitizeSiteCustomizations(Object.fromEntries(Array.from({length:80},(_,i)=>[`https://s${i}.test`,rule])))).length,50)
})
function fakePage(origin, main=true) {
  const window = {}; window.top = main ? window : {}
  const document = { changed:false, createElement:()=>({sheet:{}}), head:{appendChild(el){document.style = el.textContent}} }
  return {window,document,location:{origin,protocol:'https:'},console}
}
test('generated CSS/JS guard prevents execution after cross-origin navigation and in frames', () => {
  for (const context of [fakePage('https://wrong.test'),fakePage('https://example.com',false)]) {
    vm.runInNewContext(siteStyleSource('https://example.com',rule.css),context)
    vm.runInNewContext(siteScriptSource('https://example.com',rule.js),context)
    assert.equal(context.document.style,undefined); assert.equal(context.document.changed,false)
  }
  const context = fakePage('https://example.com')
  vm.runInNewContext(siteStyleSource('https://example.com',rule.css),context)
  vm.runInNewContext(siteScriptSource('https://example.com',rule.js),context)
  assert.equal(context.document.style,rule.css); assert.equal(context.document.changed,true)
})
test('malformed JS cannot escape guarded wrapper; CSS stays string data', () => {
  assert.throws(()=>siteScriptSource('https://example.com','}); document.changed = true; (() => {'))
  const context = fakePage('https://example.com')
  const css = '"; document.changed = true; //'
  vm.runInNewContext(siteStyleSource('https://example.com',css),context)
  assert.equal(context.document.changed,false); assert.equal(context.document.style,css)
})
