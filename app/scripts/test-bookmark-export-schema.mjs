import test from 'node:test'
import assert from 'node:assert/strict'
import { exportBookmarksHtml } from '../src/main/bookmarkHtmlExport.ts'
const date='2026-12-15T00:00:00Z'
const snapshot={version:1,selectedCollectionId:null,collections:[{id:'a',name:'Root & parent',parentId:null,color:'amber',createdAt:date},{id:'b',name:'Child',parentId:'a',color:'teal',createdAt:date}],items:[{id:'x',collectionId:'b',url:'https://example.com/?a=1&b=2',title:'<Test>',addedAt:date}]}
test('canonical collection snapshot exports nested folder and escaped link',()=>{
 const html=exportBookmarksHtml(snapshot,1)
 assert.match(html,/Root &amp; parent<\/H3>/)
 assert.match(html,/Child<\/H3>/)
 assert.match(html,/https:\/\/example.com\/\?a=1&amp;b=2/)
 assert.match(html,/&lt;Test&gt;/)
 assert.ok(html.indexOf('Root &amp; parent')<html.indexOf('Child'))
 assert.ok(html.indexOf('Child')<html.indexOf('&lt;Test&gt;'))
 assert.equal((html.match(/<DL>/g)||[]).length,(html.match(/<\/DL>/g)||[]).length)
})
