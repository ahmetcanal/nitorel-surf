import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
const read = p => readFileSync(new URL('../public/' + p, import.meta.url), 'utf8')
const html = read('index.html')
test('structured data and local section anchors', () => {
  const ld = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)
  assert.ok(ld)
  assert.ok(JSON.parse(ld[1])['@graph'].some(x => x['@type'] === 'SoftwareApplication'))
  for (const id of ['kenar','bulut','araclar']) assert.equal((html.match(new RegExp('id="' + id + '"','g')) || []).length, 1)
  for (const id of ['kenar','bulut']) assert.ok(html.includes('href="#'+id+'"'))
})
test('sidebar example supports selection and arrow keys', () => {
  const script = html.match(/<script>\s*(\(\(\) => \{\s*const tabs = \[\.\.\.document\.querySelectorAll\('\.guide-tabs[\s\S]*?)<\/script>/)
  assert.ok(script)
  const tabs = Array.from({length:3}, (_,i) => ({
    id:'guide-'+i, attrs:{}, events:{}, focus(){this.focused=true},
    setAttribute(k,v){this.attrs[k]=v}, addEventListener(k,v){this.events[k]=v}
  }))
  const nodes = Object.fromEntries(['guide-panel','guide-title','guide-desc'].map(id=>[id,{setAttribute(k,v){this[k]=v}}]))
  vm.runInNewContext(script[1], {document:{querySelectorAll:()=>tabs,getElementById:id=>nodes[id]}})
  tabs[1].events.click()
  assert.equal(nodes['guide-title'].textContent,'Profiller')
  tabs[1].events.keydown({key:'ArrowRight',preventDefault(){}})
  assert.equal(nodes['guide-title'].textContent,'Arşiv')
  assert.equal(tabs[2].attrs['aria-selected'],'true')
  assert.equal(tabs[2].focused,true)
})
test('cloud descriptions and version agree', () => {
  assert.match(JSON.parse(read('version.json')).version, /^\d+\.\d+\.\d+-\d+$/)
  assert.match(read('llms-full.txt'), /Tam otomatik çakışma birleştirme desteklenmez/)
  assert.match(read('gizlilik.html'), /R2 tarayıcı düzeni/)
  assert.doesNotMatch(html, /<span>Surflet|<span>Smart Notes/)
})
