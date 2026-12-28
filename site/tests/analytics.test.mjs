import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
const src = readFileSync(new URL('../public/analytics-client.js', import.meta.url), 'utf8')
function fixture({saved, href = 'https://nitorel.surf/?utm_source=smoke&utm_campaign=surf_test&token=private#secret'} = {}) {
  const handlers = {}; const scripts = []
  const location = new URL(href)
  const dialog = {open:false, showModal(){this.open=true}, addEventListener(_, f){handlers.close=f}}
  const link = {addEventListener(_, f){handlers.link=f}}
  const document = {head:{append: s => scripts.push(s)}, createElement:()=>({}), referrer:'https://example.org/private?token=secret', cookie:'_ga=sample', getElementById:id=>id==='surf-analytics-preferences'?dialog:id==='surf-analytics-open'?link:null}
  const localStorage={getItem:()=>saved, setItem:(_,v)=>{saved=v}}
  const window={addEventListener:(name, fn)=>{handlers[name]=fn}}
  vm.runInNewContext(src,{window, document, localStorage, location, URL})
  return {window, scripts, document, dialog, choose(value){dialog.returnValue=value; handlers.close()}, saved:()=>saved}
}
const disabled = 'ga-disable-G-45441ZXE0Z'
test('first visit opens preferences without contacting Google; dismissal and refusal do not load tag', () => {
  const x = fixture()
  assert.equal(x.dialog.open,true)
  x.choose(''); assert.equal(x.saved(),undefined)
  x.choose('reject'); assert.equal(x.saved(),'reject')
  assert.equal(x.window[disabled],true)
  assert.equal(x.scripts.length,0)
})
test('consent loads one tag, filters attribution, disables ads, and can be withdrawn', () => {
  const x = fixture()
  x.choose('accept'); x.choose('accept')
  assert.equal(x.scripts.length,1)
  assert.equal(x.scripts[0].src,'https://www.googletagmanager.com/gtag/js?id=G-45441ZXE0Z')
  assert.equal(x.scripts[0].referrerPolicy,'no-referrer')
  const conf = x.window.dataLayer.find(entry=>entry[0]==='config')[2]
  assert.equal(conf.page_location,'https://nitorel.surf/?utm_source=smoke&utm_campaign=surf_test')
  assert.equal(conf.page_referrer,'https://example.org')
  assert.equal(conf.allow_google_signals,false)
  assert.equal(conf.allow_ad_personalization_signals,false)
  x.choose('reject'); assert.equal(x.window[disabled],true)
  assert.match(x.document.cookie,/_ga=; Max-Age=0/)
})
test('prior choice and scope prevent unexpected Google loads', () => {
  assert.equal(fixture({saved:'reject'}).scripts.length,0)
  assert.equal(fixture({saved:'accept'}).scripts.length,1)
  assert.equal(fixture({saved:'accept',href:'https://nitorel.surf/sor'}).scripts.length,0)
  assert.equal(fixture({saved:'accept',href:'https://preview.example/'}).scripts.length,0)
})

test('preferences box sits at the bottom, not over the page header', () => {
  const page = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8')
  // The page-wide `margin: 0` reset removes the browser's own dialog centering.
  assert.match(page, /<dialog id="surf-analytics-preferences"[^>]*margin:auto auto calc\(16px \+ env\(safe-area-inset-bottom,0px\)\)/)
})
