import {test} from 'node:test'
import assert from 'node:assert/strict'
import {portableUrl, parsePortableBackup, makePortableBackup, recoveryTree} from '../src/main/portableBackupPolicy.ts'
const source={collections:[{id:'a',name:'A',parentId:null},{id:'b',name:'B',parentId:'a'}],items:[{collectionId:'b',url:'https://example.com/path?token=abc#secret',title:'Page',cookie:'secret'}]}
const tabs=[{workspace:'Work',url:'https://example.org/?token=secret',title:'Tab',partition:'persist:secret'}]
const backup=()=>makePortableBackup(source,tabs)
test('explicit HTTP(S) only, strip secrets in query and fragment',()=>{
  assert.equal(portableUrl('https://example.com/a?q=x#y'),'https://example.com/a')
  for(const url of ['javascript:alert(1)','file:///etc/passwd','surf://surf/notebook','https://a:b@example.com','data:text/html,hi']) assert.equal(portableUrl(url),null)
})
test('allowlist only, no session data',()=>{
  const b=backup(); assert.deepEqual(Object.keys(b).sort(),['createdAt','folders','format','links','tabs','version'])
  assert.ok(!JSON.stringify(b).includes('secret')); assert.ok(!JSON.stringify(b).includes('cookie')); assert.equal(b.links.length,1)
})
test('round trip and deduplicate',()=>{const b=backup(); b.links.push(b.links[0]); b.tabs.push(b.tabs[0]); const p=parsePortableBackup(JSON.parse(JSON.stringify(b))); assert.equal(p.tabs.length,1); assert.equal(p.links.length,1)})
test('reject version, cycle, dangling folder and dangerous URL',()=>{
  assert.throws(()=>parsePortableBackup({...backup(),version:2}))
  const b=backup(); b.folders[0].parentId='b'; assert.throws(()=>parsePortableBackup(b))
  assert.throws(()=>parsePortableBackup({...backup(),links:[{folderId:'missing',url:'https://example.com'}]}))
  assert.throws(()=>parsePortableBackup({...backup(),tabs:[{url:'javascript:alert(1)'}]}))
})
test('limits and empty input',()=>{assert.throws(()=>parsePortableBackup({...backup(),tabs:Array(501).fill(tabs[0])})); assert.throws(()=>makePortableBackup({collections:[],items:[]},[]))})
test('recovery remaps IDs and preserves nesting, tabs grouped by workspace',()=>{
 let n=0; const tree=recoveryTree(backup(),()=>`new-${++n}`); const a=tree.folders.find(f=>f.name==='A'), b=tree.folders.find(f=>f.name==='B'), ws=tree.folders.find(f=>f.name==='Work');
 assert.equal(a.parentId,tree.rootId); assert.equal(b.parentId,a.id); assert.equal(tree.links[0].folderId,b.id); assert.equal(tree.links[1].folderId,ws.id); assert.equal(new Set(tree.folders.map(f=>f.id)).size,tree.folders.length)
})
