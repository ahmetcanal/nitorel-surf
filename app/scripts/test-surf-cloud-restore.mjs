import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mergeCloudCollections} from '../src/main/surfCloudRestorePolicy.ts'
const folder=(id,name,parentId=null)=>({id,name,parentId,color:'teal',createdAt:'2026-12-15'})
const link=(id,collectionId,url='https://example.com/')=>({id,collectionId,url,title:'Example',addedAt:'2026-12-15'})
const snap=(collections=[],items=[],selectedCollectionId=null)=>({version:1,collections,items,selectedCollectionId})
test('restores child before parent and preserves color and selection',()=>{
 const remote=snap([folder('child','Child','root'),folder('root','Root')],[link('l','child')],'child')
 const r=mergeCloudCollections(snap(),remote)
 assert.equal(r.folderCount,2);assert.equal(r.linkCount,1);assert.equal(r.snapshot.selectedCollectionId,'child');assert.equal(r.snapshot.collections.find(f=>f.id==='child').parentId,'root');assert.equal(r.snapshot.collections[0].color,'teal')
})
test('same state twice is a no-op',()=>{
 const remote=snap([folder('root','Root')],[link('l','root')]);const a=mergeCloudCollections(snap(),remote);const b=mergeCloudCollections(a.snapshot,remote)
 assert.equal(b.folderCount,0);assert.equal(b.linkCount,0);assert.deepEqual(b.snapshot,a.snapshot)
})
test('colliding IDs preserve both versions and remap children and links',()=>{
 const local=snap([folder('root','Local')],[link('l','root','https://local.example/')],'root');const before=JSON.stringify(local)
 const remote=snap([folder('root','Remote'),folder('child','Child','root')],[link('l','child')]);const a=mergeCloudCollections(local,remote)
 assert.equal(JSON.stringify(local),before);assert.equal(a.snapshot.selectedCollectionId,'root');assert.equal(a.conflicts,2)
 const root=a.snapshot.collections.find(f=>f.name==='Remote');assert.notEqual(root.id,'root');assert.equal(a.snapshot.collections.find(f=>f.id==='child').parentId,root.id);assert.ok(a.snapshot.items.some(l=>l.collectionId==='child'));assert.equal(a.snapshot.items[0].url,'https://local.example/')
 const b=mergeCloudCollections(a.snapshot,remote);assert.equal(b.folderCount,0);assert.equal(b.linkCount,0)
})
test('local-only objects are never removed',()=>{
 const local=snap([folder('root','Local')],[link('l','root')],'root');assert.deepEqual(mergeCloudCollections(local,snap()).snapshot,local)
})
test('invalid hierarchy fails without changing local',()=>{
 const local=snap([folder('local','Local')]);const before=JSON.stringify(local)
 assert.throws(()=>mergeCloudCollections(local,snap([folder('a','A','b'),folder('b','B','a')])));assert.equal(JSON.stringify(local),before)
})
test('over-capacity fails before persistence',()=>{
 const local=snap(Array.from({length:500},(_,i)=>folder('f'+i,'F'+i)));assert.throws(()=>mergeCloudCollections(local,snap([folder('extra','Extra')])));assert.equal(local.collections.length,500)
})
